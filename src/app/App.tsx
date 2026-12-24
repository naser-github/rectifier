import { useCallback, useEffect, useRef, useState } from "react";

import type { SourcePosition } from "../domain/diagnostics";
import type { WorkerRequest, WorkerResponse } from "../domain/workerProtocol";
import { ActionDock } from "../components/actions/ActionDock";
import { RepairChoiceDialog } from "../components/errors/RepairChoiceDialog";
import { RepairManualGuidance } from "../components/errors/RepairManualGuidance";
import { RepairPreviewDialog } from "../components/errors/RepairPreviewDialog";
import { StatusTray } from "../components/errors/StatusTray";
import { Header } from "../components/layout/Header";
import type { MobileTab } from "../components/layout/MobileWorkspaceTabs";
import {
  MobileWorkspaceTabs,
  RESULT_TAB_ID,
} from "../components/layout/MobileWorkspaceTabs";
import { Workspace } from "../components/layout/Workspace";
import { ResultPanel } from "../components/result/ResultPanel";
import { SCHEMA_OPENER, SchemaDrawer } from "../components/schema/SchemaDrawer";
import { InputPanel } from "../components/editor/InputPanel";
import type { InputEditorHandle } from "../components/editor/InputEditor";
import { TooltipProvider } from "../components/ui/Tooltip";
import { useMediaQuery } from "../hooks/useMediaQuery";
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

/** Below Tailwind's `lg`: Input and Result are tabs, the drawer is a sheet. */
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
  // The button that opened the schema drawer; null while it is closed.
  const [schemaOpener, setSchemaOpener] = useState<HTMLElement | null>(null);
  const isNarrow = useMediaQuery(PHONE_QUERY);
  const isSheetOpen = schemaOpener !== null && isNarrow;
  const toggleSchema = useCallback((button: HTMLElement): void => {
    setSchemaOpener((opener) => (opener === null ? button : null));
  }, []);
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
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div inert={isSheetOpen}>
          <Header onClearSaved={handleClearSaved} />
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* The right padding keeps the schema tab off every control. */}
          <div inert={isSheetOpen} className="flex min-h-0 flex-1 flex-col lg:pr-4">
            <MobileWorkspaceTabs
              activeTab={mobileTab}
              onTabChange={setMobileTab}
              hasResult={controller.state.result !== null || resultError !== null}
              trailing={
                isNarrow && (
                  <button
                    type="button"
                    {...{ [SCHEMA_OPENER]: "" }}
                    onClick={(e) => {
                      toggleSchema(e.currentTarget);
                    }}
                    className="mx-2 min-h-10 shrink-0 rounded-md border border-black bg-black px-3 text-xs font-extrabold text-white"
                  >
                    Schema
                  </button>
                )
              }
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

            <StatusTray
              hasInput={controller.state.input !== ""}
              validationState={controller.state.validationState}
              errors={confirmedDiagnostics}
              sizeError={controller.state.sizeError}
              uploadError={controller.state.uploadError}
              onFocusLocation={handleFocusLocation}
            />
          </div>

          <SchemaDrawer
            open={schemaOpener !== null}
            modal={isNarrow}
            returnFocusTo={schemaOpener}
            uploadError={isSheetOpen ? controller.state.uploadError : null}
            schemaText={schemaText}
            schemaStatus={controller.state.schemaStatus}
            schemaDiagnostics={controller.state.schemaDiagnostics}
            schemaWarnings={controller.state.schemaWarnings}
            schemaDraft={controller.state.schemaDraft}
            eligible={getActionEligibility(controller.state, "schema-check").enabled}
            eligibilityReason={
              getActionEligibility(controller.state, "schema-check").reason
            }
            onToggle={toggleSchema}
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
