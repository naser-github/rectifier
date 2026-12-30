import { useCallback, useEffect, useRef, useState } from "react";

import type { SourcePosition } from "../domain/diagnostics";
import type { WorkerRequest } from "../domain/workerProtocol";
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
import { Button } from "../components/ui/Button";
import { Toast } from "../components/ui/Toast";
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
import { cn } from "../lib/cn";
import { unpackResponse, type PackedResponse } from "../lib/packedResponse";
import { getActionEligibility } from "../state/actionEligibility";

const scrollToError = (element: HTMLElement | null): void => {
  // jsdom has no scrolling.
  if (typeof element?.scrollIntoView === "function") {
    element.scrollIntoView({ block: "nearest" });
  }
};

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

  // A new id restarts the toast when the input is replaced again.
  const [replacedToast, setReplacedToast] = useState<number | null>(null);
  const closeReplacedToast = useCallback((): void => {
    setReplacedToast(null);
  }, []);
  const { result } = controller.state;
  const isRepaired =
    result?.action === "repair" &&
    controller.state.diagnostics.some((d) => d.reliability === "confirmed");
  const handleUseAsInput = (): void => {
    if (result === null) return;
    editorRef.current?.replaceText(result.text);
    setReplacedToast((previous) => (previous ?? 0) + 1);
    setMobileTab("input");
    setFocusRequest({ target: "input", position: { offset: 0, line: 1, column: 1 } });
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  // The button that opened the schema drawer; null while it is closed.
  const [schemaOpener, setSchemaOpener] = useState<HTMLElement | null>(null);
  const isNarrow = useMediaQuery(PHONE_QUERY);
  const isSheetOpen = schemaOpener !== null && isNarrow;
  const toggleSchema = useCallback((button: HTMLElement): void => {
    setSchemaOpener((opener) => (opener === null ? button : null));
  }, []);
  const { resultError, schemaText, revision, resultGeneration } = controller.state;
  // The action whose result will open the Result tab on phones.
  const [awaited, setAwaited] = useState<{
    readonly revision: number;
    readonly resultGeneration: number;
  } | null>(null);
  if (awaited !== null) {
    if (awaited.revision !== revision || resultError !== null) {
      setAwaited(null);
    } else if (awaited.resultGeneration !== resultGeneration) {
      setAwaited(null);
      setMobileTab("result");
      setFocusRequest({ target: "result" });
    }
  }
  const runAction = (action: () => void) => (): void => {
    if (isNarrow) setAwaited({ revision, resultGeneration });
    action();
  };

  // Ctrl/Cmd+Enter runs the main action. Caught before the editor, which would
  // add a line. Dialogs and the schema text keep their own keys.
  const runMainAction = (): boolean => {
    if (getActionEligibility(controller.state, "repair-json").enabled) {
      repairFlow.startRepairAnalysis();
      return true;
    }
    if (getActionEligibility(controller.state, "beautify").enabled) {
      runAction(processing.beautify)();
      return true;
    }
    return false;
  };
  const mainActionRef = useRef(runMainAction);
  useEffect(() => {
    mainActionRef.current = runMainAction;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
      if (event.repeat) return;
      const { target } = event;
      if (target instanceof Element && target.closest('[role="dialog"], textarea')) {
        return;
      }
      if (document.querySelector('[aria-modal="true"]') !== null) return;
      if (mainActionRef.current()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  const confirmedDiagnostics = controller.state.diagnostics.filter(
    (d) => d.reliability === "confirmed",
  );

  const firstError = confirmedDiagnostics[0];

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
    // From 1024px a framed page of window height, but never under 680px: a
    // shorter window scrolls the page, so the actions keep their room. Below
    // 1024px the page scrolls, except under the schema sheet.
    <div
      className={cn(
        "flex justify-center text-black lg:h-[max(100dvh,680px)] lg:p-[18px]",
        isSheetOpen && "h-dvh overflow-hidden",
      )}
    >
      <div
        data-testid="app-frame"
        className="flex min-h-0 w-full max-w-[1500px] flex-col lg:rounded-[14px] lg:bg-black lg:p-[14px]"
      >
        {/* Not through `cn`: it takes the texture for a second colour. */}
        <div
          data-testid="paper"
          className={`flex min-h-0 flex-1 flex-col overflow-hidden bg-paper bg-paper-texture lg:rounded-[7px] ${
            isSheetOpen ? "" : "min-h-dvh lg:min-h-0"
          }`}
        >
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
                    className={`${mobileTab === "input" ? "block" : "hidden"} h-[45dvh] min-h-[240px] lg:block lg:h-full lg:min-h-0`}
                  >
                    <InputPanel
                      input={controller.state.input}
                      documentGeneration={controller.state.inputGeneration}
                      diagnostics={controller.state.diagnostics}
                      validationState={controller.state.validationState}
                      isExample={controller.state.isExample}
                      sizeError={controller.state.sizeError}
                      isRepaired={isRepaired}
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
                    {/* On phones the error tray sits below the fold. */}
                    {isNarrow && firstError !== undefined && !isRepaired && (
                      <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-red-accent bg-white px-3 py-1">
                        <p className="text-xs font-semibold">
                          {confirmedDiagnostics.length.toLocaleString("en-US")} error
                          {confirmedDiagnostics.length === 1 ? "" : "s"}, first on line{" "}
                          {firstError.position.line}
                        </p>
                        <Button
                          className="min-h-10 shrink-0 text-xs font-extrabold"
                          onClick={() => {
                            handleFocusLocation(firstError.position);
                          }}
                        >
                          Go to first error
                        </Button>
                      </div>
                    )}
                    <ActionDock
                      state={controller.state}
                      onBeautify={runAction(processing.beautify)}
                      onMinify={runAction(processing.minify)}
                      onConvertToYaml={runAction(processing.convertToYaml)}
                      onConvertToXml={runAction(processing.convertToXml)}
                      onConvertToCsv={runAction(processing.convertToCsv)}
                      onRepair={repairFlow.startRepairAnalysis}
                      repairButtonRef={repairButtonRef}
                      isRepaired={isRepaired}
                    />
                    {/* On phones a failed action is shown where the user is. */}
                    {isNarrow && resultError !== null && (
                      <p
                        role="alert"
                        ref={scrollToError}
                        className="mt-2 rounded-md border border-red-accent bg-white px-3 py-2 text-xs font-semibold text-red-accent"
                      >
                        {resultError}
                      </p>
                    )}
                  </div>
                }
                result={
                  <div
                    className={`${mobileTab === "result" ? "block" : "hidden"} h-[65dvh] min-h-[320px] lg:block lg:h-full lg:min-h-0`}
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

              {repairFlow.previewCandidate && (
                <RepairPreviewDialog
                  input={controller.state.input}
                  candidate={repairFlow.previewCandidate}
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
                hasUncertainErrors={controller.state.hasUncertainErrors}
                sizeError={controller.state.sizeError}
                uploadError={controller.state.uploadError}
                onFocusLocation={handleFocusLocation}
                repair={
                  isRepaired
                    ? {
                        id: resultGeneration,
                        blockedReason: controller.state.isResultInvalid
                          ? "The result is not valid JSON. Fix it first."
                          : "",
                        onUseAsInput: handleUseAsInput,
                      }
                    : undefined
                }
              />
              {replacedToast !== null && (
                <Toast
                  key={replacedToast}
                  message="Input replaced. Undo in the input brings back your text."
                  onClose={closeReplacedToast}
                />
              )}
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

  worker.onmessage = (event: MessageEvent<PackedResponse>): void => {
    unpackResponse(event.data, (data) => {
      workerLike.onmessage?.({ data });
    });
  };
  // An answer that cannot be read is lost just like a dead worker's
  worker.onerror = worker.onmessageerror = (): void => {
    workerLike.onerror?.();
  };

  return workerLike;
};
