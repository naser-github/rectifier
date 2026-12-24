import { useCallback, useEffect, useRef, useState } from "react";

import type { SourcePosition } from "../domain/diagnostics";
import { VALIDATION_FAILED_MESSAGE } from "../domain/workspace";
import type { WorkerRequest, WorkerResponse } from "../domain/workerProtocol";
import { ActionDock } from "../components/actions/ActionDock";
import { ErrorTray } from "../components/errors/ErrorTray";
import { RepairChoiceDialog } from "../components/errors/RepairChoiceDialog";
import { RepairManualGuidance } from "../components/errors/RepairManualGuidance";
import { RepairPreviewDialog } from "../components/errors/RepairPreviewDialog";
import { Header } from "../components/layout/Header";
import type { MobileTab } from "../components/layout/MobileWorkspaceTabs";
import {
  MobileWorkspaceTabs,
  RESULT_TAB_ID,
} from "../components/layout/MobileWorkspaceTabs";
import { Workspace } from "../components/layout/Workspace";
import { ResultPanel } from "../components/result/ResultPanel";
import { SchemaDrawer } from "../components/schema/SchemaDrawer";
import { InputPanel } from "../components/editor/InputPanel";
import type { InputEditorHandle } from "../components/editor/InputEditor";
import { TooltipProvider } from "../components/ui/Tooltip";
import { useProcessingActions } from "../hooks/useProcessingActions";
import { useRepairFlow } from "../hooks/useRepairFlow";
import { useWorkspaceController } from "../hooks/useWorkspaceController";
import {
  createLazyWorker,
  createWorkerClient,
  type WorkerClient,
  type WorkerLike,
} from "../hooks/useWorkerClient";
import { getActionEligibility } from "../state/actionEligibility";

/** Below Tailwind's `lg`, where Input and Result are tabs. */
const PHONE_QUERY = "(max-width: 1023px)";

export interface AppProps {
  readonly workerClient?: WorkerClient;
}

export function App({ workerClient }: AppProps) {
  if (workerClient !== undefined) {
    return (
      <TooltipProvider>
        <RectifierApp workerClient={workerClient} />
      </TooltipProvider>
    );
  }

  return <ProductionRectifierApp />;
}

function ProductionRectifierApp() {
  const [workerClient] = useState<WorkerClient>(() =>
    createWorkerClient(createLazyWorker(createJsonWorker), () => undefined),
  );

  useEffect(() => {
    return () => {
      workerClient.dispose();
    };
  }, [workerClient]);

  return (
    <TooltipProvider>
      <RectifierApp workerClient={workerClient} />
    </TooltipProvider>
  );
}

function RectifierApp({ workerClient }: { readonly workerClient: WorkerClient }) {
  const controller = useWorkspaceController(workerClient);
  const editorRef = useRef<InputEditorHandle>(null);

  const repairButtonRef = useRef<HTMLButtonElement>(null);
  const resultViewRef = useRef<HTMLDivElement>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("input");
  // Where focus goes once the repair dialog is gone and the page works again.
  const [focusRequest, setFocusRequest] = useState<
    | { readonly target: "repair-button" | "result" }
    | { readonly target: "input"; readonly position: SourcePosition }
    | null
  >(null);

  const handleEditManually = useCallback(
    (changeAt: SourcePosition | null): void => {
      // Without a proposal: the first error, else the start of the document.
      const error = controller.state.diagnostics.find(
        (d) => d.reliability === "confirmed",
      );
      setMobileTab("input");
      setFocusRequest({
        target: "input",
        position: changeAt ?? error?.position ?? { offset: 0, line: 1, column: 1 },
      });
    },
    [controller.state.diagnostics],
  );

  const handleApplied = useCallback((): void => {
    setMobileTab("result");
    setFocusRequest({ target: "result" });
  }, []);

  const repairFlow = useRepairFlow(
    controller.state,
    workerClient,
    controller.dispatch,
    {
      onEditManually: handleEditManually,
      onApplied: handleApplied,
    },
  );

  const handleReject = useCallback((): void => {
    repairFlow.rejectRepair();
    setFocusRequest({ target: "repair-button" });
  }, [repairFlow]);

  useEffect(() => {
    if (focusRequest === null) return;
    if (focusRequest.target === "repair-button") {
      repairButtonRef.current?.focus();
    } else if (focusRequest.target === "input") {
      editorRef.current?.focusCaret(focusRequest.position);
    } else if (
      typeof window.matchMedia === "function" &&
      window.matchMedia(PHONE_QUERY).matches
    ) {
      document.getElementById(RESULT_TAB_ID)?.focus();
    } else {
      resultViewRef.current?.focus();
    }
  }, [focusRequest]);

  const processing = useProcessingActions(
    workerClient,
    controller.state.revision,
    controller.dispatch,
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const { resultError, schemaText } = controller.state;
  const [seenError, setSeenError] = useState(resultError);
  // On phones the error lives on the Result tab, so a new one opens it.
  if (resultError !== seenError) {
    setSeenError(resultError);
    if (resultError !== null) setMobileTab("result");
  }

  const confirmedDiagnostics = controller.state.diagnostics.filter(
    (d) => d.reliability === "confirmed",
  );

  const handleFocusLocation = useCallback((position: SourcePosition): void => {
    editorRef.current?.focusLocation(position);
  }, []);

  const handleFileSelected = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      const file = e.target.files?.[0];
      if (!file) return;

      controller.handleFileUpload(file);

      e.target.value = "";
    },
    [controller],
  );

  const handleUploadClick = useCallback((): void => {
    fileInputRef.current?.click();
  }, []);

  const handleClearSaved = useCallback((): void => {
    void controller.clearSaved();
  }, [controller]);

  return (
    <div className="h-screen overflow-hidden bg-paper bg-paper-texture text-black">
      <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
        <Header onClearSaved={handleClearSaved} />

        <MobileWorkspaceTabs
          activeTab={mobileTab}
          onTabChange={setMobileTab}
          hasResult={controller.state.result !== null || resultError !== null}
        />

        <Workspace
          input={
            <div
              className={`${mobileTab === "input" ? "block" : "hidden"} h-full min-h-0 lg:block`}
            >
              <InputPanel
                input={controller.state.input}
                documentGeneration={controller.state.inputGeneration}
                diagnostics={controller.state.diagnostics}
                validationState={controller.state.validationState}
                isExample={controller.state.isExample}
                sizeError={controller.state.sizeError}
                editorRef={editorRef}
                onInputChange={controller.handleInputChange}
                onOversizeInput={controller.handleInputRejected}
                onUpload={handleUploadClick}
                onClear={controller.handleClear}
                onFocusLocation={handleFocusLocation}
              />
            </div>
          }
          actions={
            <div
              className={`${mobileTab === "input" ? "block" : "hidden"} h-full min-h-0 lg:block`}
            >
              <ActionDock
                state={controller.state}
                onBeautify={processing.beautify}
                onMinify={processing.minify}
                onConvertToYaml={processing.convertToYaml}
                onConvertToXml={processing.convertToXml}
                onConvertToCsv={processing.convertToCsv}
                onRepair={repairFlow.startRepairAnalysis}
                repairButtonRef={repairButtonRef}
              />
            </div>
          }
          result={
            <div
              className={`${mobileTab === "result" ? "block" : "hidden"} h-full min-h-0 lg:block`}
            >
              <ResultPanel
                viewRef={resultViewRef}
                result={controller.state.result}
                resultError={controller.state.resultError}
                lastValidJson={controller.state.lastValidJson}
                isResultInvalid={controller.state.isResultInvalid}
                documentGeneration={controller.state.resultGeneration}
                onResultEdit={controller.handleResultEdit}
                tree={controller.tree}
                onRequestTree={controller.requestTree}
              />
            </div>
          }
        />

        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handleFileSelected}
        />

        {repairFlow.showSafePreview && repairFlow.safeCandidate && (
          <RepairPreviewDialog
            input={controller.state.input}
            candidate={repairFlow.safeCandidate}
            open={true}
            onAccept={repairFlow.acceptRepair}
            onReject={handleReject}
          />
        )}

        {repairFlow.showAmbiguousChoices && (
          <RepairChoiceDialog
            input={controller.state.input}
            choices={repairFlow.ambiguousChoices}
            manualGuidance=""
            open={true}
            onApply={repairFlow.applyAmbiguousChoice}
            onEditManually={repairFlow.editManually}
            onClose={handleReject}
          />
        )}

        {repairFlow.showManualGuidance && repairFlow.manualGuidance && (
          <RepairManualGuidance
            open={true}
            guidance={repairFlow.manualGuidance}
            onEditManually={() => {
              repairFlow.editManually();
            }}
            onClose={handleReject}
          />
        )}

        <section
          aria-label="Validation status"
          className="border-t border-line bg-white/45 px-5 py-3"
        >
          {controller.state.uploadError !== null && (
            <p role="alert" className="text-sm font-semibold text-red-accent">
              {controller.state.uploadError}
            </p>
          )}
          {controller.state.sizeError !== null ? (
            <p className="text-sm font-semibold text-red-accent">
              {controller.state.sizeError}
            </p>
          ) : controller.state.validationState === "failed" ? (
            <p className="text-sm font-semibold text-red-accent">
              {VALIDATION_FAILED_MESSAGE}
            </p>
          ) : confirmedDiagnostics.length > 0 ? (
            <ErrorTray
              diagnostics={confirmedDiagnostics}
              onFocusLocation={handleFocusLocation}
            />
          ) : (
            <p className="text-sm font-semibold text-muted">
              {controller.state.input === ""
                ? "Paste or upload JSON to start."
                : controller.state.eligibility === null
                  ? "Checking JSON\u2026"
                  : "JSON is valid. Validation runs automatically."}
            </p>
          )}
        </section>

        <SchemaDrawer
          open={schemaOpen}
          schemaText={schemaText}
          schemaStatus={controller.state.schemaStatus}
          schemaDiagnostics={controller.state.schemaDiagnostics}
          schemaWarnings={controller.state.schemaWarnings}
          schemaDraft={controller.state.schemaDraft}
          eligible={getActionEligibility(controller.state, "schema-check").enabled}
          eligibilityReason={
            getActionEligibility(controller.state, "schema-check").reason
          }
          onToggle={() => {
            setSchemaOpen(!schemaOpen);
          }}
          onSchemaTextChange={controller.handleSchemaChange}
          onSchemaUpload={controller.handleSchemaUpload}
          onCheckSchema={() => {
            processing.validateSchema(schemaText);
          }}
          onClear={() => {
            controller.handleSchemaChange("");
          }}
        />
      </div>
    </div>
  );
}

const createJsonWorker = (): WorkerLike => {
  const worker = new Worker(new URL("../worker/json.worker.ts", import.meta.url), {
    type: "module",
  });
  const workerLike: WorkerLike = {
    onmessage: null,
    onerror: null,
    post(request: WorkerRequest): void {
      worker.postMessage(request);
    },
    terminate(): void {
      worker.terminate();
    },
  };

  worker.onmessage = (event: MessageEvent<WorkerResponse>): void => {
    workerLike.onmessage?.({ data: event.data });
  };
  // An answer that cannot be read is lost just like a dead worker's
  worker.onerror = worker.onmessageerror = (): void => {
    workerLike.onerror?.();
  };

  return workerLike;
};
