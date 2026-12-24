declare module "*.txt" { const s: string; export default s }
declare module "runtime:source" { const s: string; export default s }
declare module "lessons:code" { const c: Record<string, { start: string; solution: string }>; export default c }
