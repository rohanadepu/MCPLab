import { color, modeInfo } from "./benchmarkDisplay";
import "./toolModeGuide.css";

export const toolModeGuideUrl = "#architecture?section=toolmode";

const variants = [
  {
    id: "toolmode",
    description: "The original routing rules, held fixed as the benchmark baseline. It still chooses a route for each task. It uses Traditional MCP when the full catalog fits, Search when it needs to discover tools, or Code Mode for requests likely to aggregate large results.",
  },
  {
    id: "toolmode-v2",
    description: "Version two of ToolMode could put up to three likely tools in front of the model immediately on small catalogs. It ranked tools by matching request words to tool names and descriptions, with Search available for anything else. Broad listings could rank ahead of a precise lookup.",
  },
  {
    id: "toolmode-v3",
    description: "The refined shortlist gives more weight to exact lookups and penalizes extra words in tool names that the request did not match. It still keeps Search available, so the model can discover more tools as needed.",
  },
];

export function ToolModeVariants() {
  return <dl className="toolmode-variants">
    {variants.map(variant => {
      const mode = modeInfo(variant.id);
      return <div key={variant.id} style={color(mode.color)}>
        <dt>{mode.name}</dt><dd>{variant.description}</dd>
      </div>;
    })}
  </dl>;
}

export function ToolModeDisclosure() {
  return <details className="toolmode-disclosure">
    <summary>How the ToolMode versions differ</summary>
    <ToolModeVariants />
    <a className="findings-link" href={toolModeGuideUrl}>See a recorded example in Architecture</a>
  </details>;
}
