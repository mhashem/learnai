import * as monaco from "monaco-editor";
import LIB from "./lab.d.txt";

const ts: any = (monaco as any).typescript ?? (monaco.languages as any).typescript;
(self as any).MonacoEnvironment = {
  getWorker: (_: string, label: string) => new Worker(label === "typescript" || label === "javascript" ? "ts.worker.js" : "editor.worker.js"),
};
const d = ts.typescriptDefaults;
d.setCompilerOptions({ target: 9, module: 1, moduleResolution: 2, strict: true, noImplicitAny: false, allowNonTsExtensions: true, lib: ["es2022", "webworker"] });
d.setEagerModelSync(true);
d.addExtraLib(LIB, "file:///node_modules/lab/index.d.ts");

const themes = { light: "lab-light", dark: "lab-dark" };
const rules = (k: string, s: string, c: string) => [{ token: "keyword", foreground: k }, { token: "string", foreground: s }, { token: "comment", foreground: c }, { token: "number", foreground: s }];
monaco.editor.defineTheme(themes.light, { base: "vs", inherit: true, rules: rules("1f3fd0", "b0390f", "5a6173"), colors: { "editor.background": "#ffffff", "editorLineNumber.foreground": "#8a90a0", "editor.lineHighlightBackground": "#f3f5fc" } });
monaco.editor.defineTheme(themes.dark, { base: "vs-dark", inherit: true, rules: rules("93a8ff", "ff9f7d", "9aa3ba"), colors: { "editor.background": "#12141c", "editorLineNumber.foreground": "#767e94", "editor.lineHighlightBackground": "#1b1f2c" } });

const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };

export class Editor {
  private ed: monaco.editor.IStandaloneCodeEditor;
  private changing = false;
  constructor(host: HTMLElement, private onEdit: (code: string) => void, onRun: () => void, onProblems: (n: number) => void) {
    this.ed = monaco.editor.create(host, {
      theme: isDark() ? themes.dark : themes.light, automaticLayout: true, minimap: { enabled: false }, fontFamily: "PlexMono, ui-monospace, Menlo, Consolas, monospace", fontSize: 14, lineHeight: 21,
      scrollBeyondLastLine: false, tabSize: 2, padding: { top: 12, bottom: 12 }, fixedOverflowWidgets: true, wordWrap: "on", wrappingIndent: "indent", renderLineHighlight: "line", ariaLabel: "Code editor. Press Control M to move focus with Tab.",
      stickyScroll: { enabled: false }, scrollbar: { alwaysConsumeMouseWheel: false },
    });
    document.fonts.load("14px PlexMono").then(() => monaco.editor.remeasureFonts());
    const theme = () => monaco.editor.setTheme(isDark() ? themes.dark : themes.light);
    new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ["data-theme"] });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme);
    this.ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, onRun);
    this.ed.onDidChangeModelContent(() => { if (!this.changing) this.onEdit(this.ed.getValue()); });
    monaco.editor.onDidChangeMarkers(() => onProblems(this.problems().length));
  }
  open(id: string, code: string) {
    const uri = monaco.Uri.parse(`file:///step-${id}.ts`), old = this.ed.getModel();
    this.changing = true;
    let m = monaco.editor.getModel(uri);
    if (m) m.setValue(code); else m = monaco.editor.createModel(code, "typescript", uri);
    this.ed.setModel(m); this.ed.setScrollTop(0);
    if (old && old !== m) old.dispose();
    this.changing = false;
  }
  get code() { return this.ed.getValue(); }
  problems() { const m = this.ed.getModel(); return m ? monaco.editor.getModelMarkers({ resource: m.uri }).filter((x) => x.severity === monaco.MarkerSeverity.Error) : []; }
  /** TypeScript to JavaScript. Types may be wrong, but the text has to parse. */
  async compile(): Promise<{ js: string } | { error: string }> {
    const m = this.ed.getModel()!;
    const worker = await (await ts.getTypeScriptWorker())(m.uri), file = m.uri.toString();
    const bad = await worker.getSyntacticDiagnostics(file);
    if (bad.length) {
      const text = typeof bad[0].messageText === "string" ? bad[0].messageText : bad[0].messageText.messageText;
      return { error: `Line ${m.getPositionAt(bad[0].start ?? 0).lineNumber}: ${text}` };
    }
    const out = await worker.getEmitOutput(file);
    return { js: out.outputFiles.find((f: any) => f.name.endsWith(".js"))?.text ?? "" };
  }
}
