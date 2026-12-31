import { APP_CONFIG } from "./config.js";
import { initShell } from "./shell/shell.js";
import { mountIcon } from "./utils/icons.js";
import { initCombo } from "./components/combo.js";
import { initToggleButton } from "./components/toggle-button.js";
import { initAboutDialog } from "./components/about-dialog.js";
import { initPopover } from "./components/popover.js";
import { initCodeBlock } from "./components/code-block.js";
import { initTutorial } from "./components/tutorial.js";
import { transform } from "./transform.js";
import { renderHighlighted } from "./highlight.js";
import {
  fetchExample,
  fetchExampleManifest,
  pickRandomExample,
} from "./examples.js";
import { selectElementContents } from "./editor.js";
import { copyText } from "./utils/clipboard.js";
import {
  getAppStorage,
  isAppStorageEnabled,
  registerAppStorageKey,
  setAppStorage,
} from "./utils/app-storage.js";
import {
  MAPPING_STORAGE_KEY,
  getMappingForTransform,
  loadDefaultMapping,
  resolveMappingState,
  wasStoredMappingInvalid,
} from "./mapping-store.js";
import {
  initMappingDialog,
  requestMappingReset,
  refreshMappingEditorAvailability,
} from "./mapping-dialog.js";

/* This tool is a single-viewport editor — disable the shell’s floating page-nav
   jumps (and heading strip) rather than leaving them over the code panes. */
initShell({ pageNav: false });
document.getElementById("page-nav")?.remove();

const inputCodeBlockEl = document.getElementById("input-code-block");
const outputCodeBlockEl = document.getElementById("output-code-block");
const inputCodeBlock = initCodeBlock(inputCodeBlockEl);
const outputCodeBlock = initCodeBlock(outputCodeBlockEl);
const inputEl = inputCodeBlockEl.querySelector(".code-block-editor");
const inputHighlightEl = document.getElementById("input-highlight");
const outputHighlightEl = document.getElementById("output-highlight");
const outputPreEl = outputHighlightEl.closest("pre");
inputEl.placeholder = "Insert your M code here";
outputHighlightEl.dataset.placeholder =
  "Transformed code appears here";
const exampleCombo = document.getElementById("example-combo");
const exampleBtn = document.getElementById("example-btn");
const exampleMenuBtn = document.getElementById("example-menu-btn");
const exampleMenu = document.getElementById("example-menu");
const clearBtn = document.getElementById("clear-btn");
const copyBtn = document.getElementById("copy-btn");
const bannerEl = document.getElementById("banner");
const bannerIconEl = document.getElementById("banner-icon");
const bannerBodyEl = document.getElementById("banner-body");
const mappingBannerEl = document.getElementById("mapping-banner-row");
const mappingBannerTextEl = document.getElementById("mapping-banner-text");
const mappingResetBannerBtn = document.getElementById("mapping-reset-banner-btn");

const BANNER_ICONS = {
  warning: "warning",
  error: "error",
  info: "info",
  success: "success",
  note: "note",
  important: "important",
};
const stepHighlightToggle = document.getElementById("step-highlight-toggle");
const stepHighlightLegend = document.getElementById("step-highlight-legend");
const syntaxHighlightToggle = document.getElementById("syntax-highlight-toggle");
const verboseNamesToggle = document.getElementById("verbose-names-toggle");
const alwaysNumberToggle = document.getElementById("always-number-toggle");

const STEP_HIGHLIGHT_STORAGE_KEY = "step-highlight";
const SYNTAX_HIGHLIGHT_STORAGE_KEY = "syntax-highlight";
const VERBOSE_NAMES_STORAGE_KEY = "verbose-names";
const ALWAYS_NUMBER_STORAGE_KEY = "always-number";
registerAppStorageKey(STEP_HIGHLIGHT_STORAGE_KEY, { label: "Step highlight toggle" });
registerAppStorageKey(SYNTAX_HIGHLIGHT_STORAGE_KEY, { label: "Syntax highlight toggle" });
registerAppStorageKey(VERBOSE_NAMES_STORAGE_KEY, { label: "Verbose step names toggle" });
registerAppStorageKey(ALWAYS_NUMBER_STORAGE_KEY, { label: "Always number steps toggle" });
registerAppStorageKey(MAPPING_STORAGE_KEY, { label: "Custom step mapping" });

let mapping = {};
let mappingState = null;
let examples = [];
let lastLoadedExampleFile = null;
let lastRenames = null;
let inputText = "";
let outputText = "";
let isComposing = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let inputEditTimer = null;
const INPUT_EDIT_DEBOUNCE_MS = 75;

function getStepHighlightEnabled() {
  return getAppStorage(STEP_HIGHLIGHT_STORAGE_KEY) !== false;
}

function getSyntaxHighlightEnabled() {
  return getAppStorage(SYNTAX_HIGHLIGHT_STORAGE_KEY) !== false;
}

function getVerboseNamesEnabled() {
  return getAppStorage(VERBOSE_NAMES_STORAGE_KEY) !== false;
}

function getAlwaysNumberEnabled() {
  return getAppStorage(ALWAYS_NUMBER_STORAGE_KEY) === true;
}

let stepHighlightEnabled = getStepHighlightEnabled();
let syntaxHighlightEnabled = getSyntaxHighlightEnabled();
let verboseNamesEnabled = getVerboseNamesEnabled();
let alwaysNumberEnabled = getAlwaysNumberEnabled();

function getTransformOptions() {
  return {
    namingMode: verboseNamesEnabled ? "verbose" : "numbered",
    alwaysNumber: alwaysNumberEnabled,
  };
}

function getHighlightOptions() {
  return {
    stepHighlightEnabled,
    syntaxHighlightEnabled,
  };
}

function syncMappingVersionBanner() {
  if (!mappingState?.isCustom) {
    mappingBannerEl.classList.add("hidden");
    mappingBannerTextEl.textContent = "";
    return;
  }

  const storedLabel = mappingState.storedVersion
    ? `v${mappingState.storedVersion}`
    : "undefined";

  if (mappingState.isOutdated) {
    mappingBannerTextEl.textContent = `Your mapping (${storedLabel}) is older than the current (v${mappingState.currentVersion}).`;
    mappingBannerEl.classList.remove("hidden");
    return;
  }

  if (mappingState.isFuture) {
    mappingBannerTextEl.textContent = `Your mapping (${storedLabel}) is newer than the current (v${mappingState.currentVersion}).`;
    mappingBannerEl.classList.remove("hidden");
    return;
  }

  mappingBannerEl.classList.add("hidden");
  mappingBannerTextEl.textContent = "";
}

function refreshMappingState() {
  mappingState = resolveMappingState();
  syncMappingVersionBanner();
}

function showBanner(messages, type = "warning") {
  if (!messages.length) {
    bannerEl.classList.add("hidden");
    bannerBodyEl.textContent = "";
    return;
  }

  const iconName = BANNER_ICONS[type] ?? "warning";
  bannerEl.className = `banner banner-${type}`;
  bannerEl.setAttribute("role", type === "error" ? "alert" : "status");
  bannerIconEl.dataset.icon = iconName;
  mountIcon(bannerIconEl, iconName, { className: "banner-icon-svg" });
  bannerBodyEl.textContent = messages.join(" ");
  bannerEl.classList.remove("hidden");
}

function filterLiveWarnings(warnings, text) {
  if (!text.trim()) return [];
  const complete = /\blet\b/i.test(text) && /\bin\b/i.test(text);
  return warnings.filter((w) => {
    if (w.includes("collision")) return true;
    if (!complete) return false;
    if (w === "Input is empty.") return false;
    return true;
  });
}

function updateInputDisplay(caret) {
  if (inputCodeBlock.getSource() !== inputText) {
    inputCodeBlock.setSource(inputText);
  }
  inputHighlightEl.innerHTML = inputText
    ? renderHighlighted(inputText, "input", lastRenames, getHighlightOptions())
    : "";

  if (caret !== undefined) {
    inputEl.setSelectionRange(caret, caret);
  }
}

function updateOutputHighlight() {
  outputCodeBlock.setSource(outputText);
  outputHighlightEl.classList.toggle("is-empty", !outputText);
  outputHighlightEl.innerHTML = outputText
    ? renderHighlighted(outputText, "output", lastRenames, getHighlightOptions())
    : "";
}

function runTransform(caret) {
  const result = transform(
    inputText,
    getMappingForTransform(mapping),
    getTransformOptions()
  );
  lastRenames = result.renames;
  outputText = result.output;
  copyBtn.disabled = !outputText;

  if (caret === undefined && document.activeElement === inputEl) {
    caret = inputEl.selectionStart;
  }

  updateInputDisplay(caret);
  updateOutputHighlight();

  const warnings = filterLiveWarnings(result.warnings, inputText);
  showBanner(
    warnings,
    warnings.some((w) => w.includes("collision")) ? "error" : "warning"
  );
}

function cancelPendingInputEdit() {
  if (inputEditTimer !== null) {
    clearTimeout(inputEditTimer);
    inputEditTimer = null;
  }
}

function handleInputEdit() {
  const caret = inputEl.selectionStart;
  inputText = inputEl.value;
  cancelPendingInputEdit();
  inputEditTimer = setTimeout(() => {
    inputEditTimer = null;
    runTransform(
      document.activeElement === inputEl ? inputEl.selectionStart : caret
    );
  }, INPUT_EDIT_DEBOUNCE_MS);
}

function runTransformNow(caret) {
  cancelPendingInputEdit();
  runTransform(caret);
}

function setInputText(text, caret) {
  cancelPendingInputEdit();
  inputText = text;
  inputCodeBlock.setSource(text);
  runTransform(caret ?? text.length);
}

function rerunFromToggle() {
  if (document.activeElement === inputEl) {
    inputText = inputEl.value;
  }
  runTransformNow(
    document.activeElement === inputEl ? inputEl.selectionStart : undefined
  );
}

async function loadMapping() {
  try {
    await loadDefaultMapping();
    refreshMappingState();
    mapping = mappingState.mapping;

    if (wasStoredMappingInvalid()) {
      showBanner(
        ["Stored mapping was invalid and has been ignored. Using default mapping."],
        "warning"
      );
    }

    runTransform(0);
    return true;
  } catch (err) {
    showBanner(
      [
        `Could not load mapping.json: ${err.message}. Run from a local server or deploy to GitHub Pages.`,
      ],
      "error"
    );
    return false;
  }
}

function setMapping(nextMapping) {
  mapping = nextMapping;
  refreshMappingState();
  if (document.activeElement === inputEl) {
    inputText = inputEl.value;
  }
  const caret =
    document.activeElement === inputEl ? inputEl.selectionStart : undefined;
  runTransformNow(caret);
}

const COPY_OUTPUT_LABEL = "Copy output";
const COPY_FEEDBACK_MS = 2000;

/** @type {number | undefined} */
let copyFeedbackTimer;

function flashCopyOutputFeedback(ok) {
  const flash = ok ? "Copied" : "Failed";
  const prevAria = copyBtn.getAttribute("aria-label") || COPY_OUTPUT_LABEL;
  copyBtn.textContent = flash;
  copyBtn.setAttribute("aria-label", flash);
  if (copyFeedbackTimer !== undefined) {
    window.clearTimeout(copyFeedbackTimer);
  }
  copyFeedbackTimer = window.setTimeout(() => {
    copyBtn.textContent = COPY_OUTPUT_LABEL;
    copyBtn.setAttribute("aria-label", prevAria);
    copyFeedbackTimer = undefined;
  }, COPY_FEEDBACK_MS);
}

async function copyOutput() {
  const ok = await copyText(outputText);
  flashCopyOutputFeedback(ok);
}

copyBtn.addEventListener("click", copyOutput);

outputPreEl.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
    e.preventDefault();
    if (outputText) {
      selectElementContents(outputHighlightEl);
    }
  }
});

function refreshHighlights() {
  const caret =
    document.activeElement === inputEl ? inputEl.selectionStart : undefined;
  updateInputDisplay(caret);
  updateOutputHighlight();
}

/* Toolbar toggles — template toggle-button drives aria-pressed; the app keeps
   inline glyph SVGs, storage, and dynamic tooltip / aria-label copy. */

initToggleButton(stepHighlightToggle, {
  defaultPressed: stepHighlightEnabled,
  onChange: ({ pressed, source }) => {
    stepHighlightEnabled = pressed;
    setAppStorage(STEP_HIGHLIGHT_STORAGE_KEY, pressed);
    stepHighlightLegend.classList.toggle("is-disabled", !pressed);
    if (source !== "init") refreshHighlights();
  },
});

initToggleButton(syntaxHighlightToggle, {
  defaultPressed: syntaxHighlightEnabled,
  onChange: ({ pressed, source }) => {
    syntaxHighlightEnabled = pressed;
    setAppStorage(SYNTAX_HIGHLIGHT_STORAGE_KEY, pressed);
    if (source !== "init") refreshHighlights();
  },
});

initToggleButton(verboseNamesToggle, {
  defaultPressed: verboseNamesEnabled,
  onChange: ({ pressed, source }) => {
    verboseNamesEnabled = pressed;
    setAppStorage(VERBOSE_NAMES_STORAGE_KEY, pressed);
    verboseNamesToggle.setAttribute(
      "aria-label",
      pressed ? "Verbose steps" : "Simple steps"
    );
    verboseNamesToggle.dataset.tooltip = pressed
      ? "Verbose steps"
      : "Simple steps";
    if (source !== "init") rerunFromToggle();
  },
});

initToggleButton(alwaysNumberToggle, {
  defaultPressed: alwaysNumberEnabled,
  onChange: ({ pressed, source }) => {
    alwaysNumberEnabled = pressed;
    setAppStorage(ALWAYS_NUMBER_STORAGE_KEY, pressed);
    alwaysNumberToggle.setAttribute(
      "aria-label",
      pressed ? "Number repeated steps" : "Always number steps"
    );
    alwaysNumberToggle.dataset.tooltip = pressed
      ? "Always number steps"
      : "Number repeated steps";
    if (source !== "init") rerunFromToggle();
  },
});

/* Examples — template combo (split button + popup menu) */

function setExampleControlsEnabled(enabled) {
  exampleBtn.disabled = !enabled;
  exampleMenuBtn.disabled = !enabled;
}

function renderExampleMenu() {
  exampleMenu.replaceChildren(
    ...examples.map(({ file, label }) => {
      const item = document.createElement("li");
      item.setAttribute("role", "none");

      const button = document.createElement("button");
      button.type = "button";
      button.className = "combo-menu-item";
      button.setAttribute("role", "menuitem");
      button.dataset.value = file;
      button.textContent = label;

      item.appendChild(button);
      return item;
    })
  );
}

async function loadExampleByName(filename) {
  try {
    const text = await fetchExample(filename);
    lastLoadedExampleFile = filename;
    setInputText(text);
    inputEl.focus();
  } catch (err) {
    showBanner([`Could not load example "${filename}": ${err.message}.`], "error");
  }
}

async function loadRandomExample() {
  const example = pickRandomExample(examples, lastLoadedExampleFile);
  if (!example) return;
  await loadExampleByName(example.file);
}

async function loadExamples() {
  try {
    examples = await fetchExampleManifest();
    renderExampleMenu();
    setExampleControlsEnabled(examples.length > 0);
    if (!examples.length) {
      showBanner(["No examples found in examples/."], "warning");
    }
  } catch (err) {
    setExampleControlsEnabled(false);
    showBanner([`Could not load examples: ${err.message}.`], "error");
  }
}

initCombo(exampleCombo, {
  onMainClick: () => {
    loadRandomExample();
  },
  onSelect: ({ value }) => {
    if (value) loadExampleByName(value);
  },
});

clearBtn.addEventListener("click", () => {
  setInputText("");
  inputEl.focus();
});

inputCodeBlockEl.addEventListener("click", (e) => {
  if (inputEl.contains(e.target)) return;
  inputEl.focus();
});

inputEl.addEventListener("compositionstart", () => {
  isComposing = true;
});

inputEl.addEventListener("compositionend", () => {
  isComposing = false;
  const caret = inputEl.selectionStart;
  inputText = inputEl.value;
  runTransformNow(caret);
});

inputEl.addEventListener("input", () => {
  if (isComposing) return;
  handleInputEdit();
});

mappingResetBannerBtn.addEventListener("click", () => {
  requestMappingReset();
});

document.addEventListener(APP_CONFIG.themeChangeEvent, () => {
  refreshHighlights();
});

initMappingDialog({
  onMappingChange: setMapping,
  onMappingReset: refreshMappingState,
});
loadMapping().then(() => {
  refreshMappingEditorAvailability();
});
const ABOUT_HINT_STORAGE_KEY = "about-hint-seen";
registerAppStorageKey(ABOUT_HINT_STORAGE_KEY, { label: "First-visit hint dismissed" });
const aboutOpenBtn = document.getElementById("about-open-btn");

/** @type {ReturnType<typeof initPopover> | null} */
let aboutHintPopover = null;

function hasSeenAboutHint() {
  /* Storage disabled: treat as seen so the hint does not reappear every visit. */
  if (!isAppStorageEnabled()) return true;
  return getAppStorage(ABOUT_HINT_STORAGE_KEY) === true;
}

function markAboutHintSeen() {
  setAppStorage(ABOUT_HINT_STORAGE_KEY, true);
}

function dismissAboutHint() {
  if (!aboutHintPopover) return;
  const popover = aboutHintPopover;
  aboutHintPopover = null;
  markAboutHintSeen();
  popover.destroy();
}

initAboutDialog({
  dialogEl: document.getElementById("about-dialog"),
  openTriggers: [aboutOpenBtn],
  onOpen: () => dismissAboutHint(),
});

if (aboutOpenBtn instanceof HTMLElement && !hasSeenAboutHint()) {
  aboutHintPopover = initPopover({
    anchor: aboutOpenBtn,
    body: "Check here for more info and a guided tour!",
    position: "right",
    dismissible: false,
    trapFocus: false,
    actions: [
      {
        label: "Got it",
        className: "btn btn-primary",
        closeOnClick: false,
        onClick: () => dismissAboutHint(),
      },
    ],
    onClose: () => {
      if (!aboutHintPopover) return;
      const popover = aboutHintPopover;
      aboutHintPopover = null;
      markAboutHintSeen();
      queueMicrotask(() => popover.destroy());
    },
  });
  // Let shell / layout settle before measuring the anchor.
  window.requestAnimationFrame(() => {
    aboutHintPopover?.open();
  });
}

initTutorial({
  id: "pqm-overview",
  startTriggers: [document.getElementById("start-tour-btn")],
  steps: [
    {
      target: ".panes",
      title: "Input / Output",
      body: "Insert your M code, the transformed output will be generated automatically.",
      position: "right",
    },
    {
      target: ".toolbar-mapping",
      title: "Step mapping",
      body: "Customise the mapping with your own step names and identifiers.",
      position: "bottom",
    },
    {
      target: "#verbose-names-toggle",
      title: "Step name style",
      body: "Switch between short names (default) and more descriptive step names. Verbose mode attempts to extract a descriptor from the step function.",
      position: "bottom",
    },
    {
      target: "#always-number-toggle",
      title: "Number repeated steps",
      body: "Choose between numbering recurring identical steps (default) or numbering all steps.",
      position: "bottom",
    },
    {
      target: "#highlight-toggles",
      title: "Highlighting",
      body: "Toggle syntax highlighting and step highlighting. Step highlighting uses the legend to visually identify transformations.",
      position: "bottom",
    },
    {
      target: "#example-combo",
      title: "Try it out",
      body: "Press the button now to see the transformation in action!",
      position: "bottom",
      interactive: true,
      advanceOn: "click",
    },
  ],
});
loadExamples();
