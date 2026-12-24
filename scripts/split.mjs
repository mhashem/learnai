// A lesson file holds both versions: //[[ solution //== starting code //]]
export function split(src) {
  const start = [], solution = [];
  let mode = "both";
  for (const l of src.trimEnd().split("\n")) {
    if (l.startsWith("//[[")) mode = "solution";
    else if (l.startsWith("//==")) mode = "start";
    else if (l.startsWith("//]]")) mode = "both";
    else { if (mode !== "start") solution.push(l); if (mode !== "solution") start.push(l); }
  }
  return { start: start.join("\n") + "\n", solution: solution.join("\n") + "\n" };
}
