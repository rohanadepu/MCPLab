import { parse } from "acorn";

export function prepareSource(source: string) {
  const program = parse(source, {
    ecmaVersion: "latest",
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true,
  });
  const last = program.body.at(-1);
  if (last?.type !== "ExpressionStatement" || "directive" in last) {
    return { source, implicitReturn: false };
  }
  const expression = source.slice(last.expression.start, last.expression.end);
  const body = source.slice(0, last.start) + "return (" + expression + ");" + source.slice(last.end);
  return { source: body, implicitReturn: true };
}
