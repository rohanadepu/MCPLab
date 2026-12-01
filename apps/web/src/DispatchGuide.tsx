import { color, modeInfo } from "./benchmarkDisplay";
import "./dispatchGuide.css";

export const dispatchGuideUrl = "#architecture?section=mcp-dispatch";

const variants = [
  {
    id: "mcp-dispatch",
    description: "The original routing rules, held fixed as the benchmark baseline. It still chooses a route for each task. It uses Traditional MCP when the full catalog fits, Search when it needs to discover tools, or Code Mode for requests likely to aggregate large results.",
  },
  {
    id: "mcp-dispatch-v2",
    description: "Version two of MCP Dispatch could put up to three likely tools in front of the model immediately on small catalogs. It ranked tools by matching request words to tool names and descriptions, with Search available for anything else. Broad listings could rank ahead of a precise lookup.",
  },
  {
    id: "mcp-dispatch-v3",
    description: "The refined shortlist gives more weight to exact lookups and penalizes extra words in tool names that the request did not match. It still keeps Search available, so the model can discover more tools as needed.",
  },
];

export function DispatchVariants() {
  return <dl className="mcp-dispatch-variants">
    {variants.map(variant => {
      const mode = modeInfo(variant.id);
      return <div key={variant.id} style={color(mode.color)}>
        <dt>{mode.name}</dt><dd>{variant.description}</dd>
      </div>;
    })}
  </dl>;
}

export function DispatchDisclosure() {
  return <details className="mcp-dispatch-disclosure">
    <summary>How the MCP Dispatch versions differ</summary>
    <DispatchVariants />
    <a className="findings-link" href={dispatchGuideUrl}>See a recorded example in Architecture</a>
  </details>;
}
