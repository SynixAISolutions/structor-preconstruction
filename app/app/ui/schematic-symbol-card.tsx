import { symbolInstaller, symbolLooks, symbolTradeName, type SymbolType } from "../../lib/plan-symbols";
import type { SchematicLevel } from "../../lib/schematic-model";
import { Button } from "./shared";
import { symbolBadge, symbolColor } from "./schematic-symbols";

/** The symbol picked on the 3D model: what it is, who installs it, how the legend draws it, and where to check it. */
export function SymbolCard({ level, type, count, onClose, onPlan, onLegend }: {
  level: SchematicLevel; type: SymbolType; /** Copies of this symbol on the level. */ count: number;
  onClose: () => void; onPlan?: () => void; onLegend?: () => void;
}) {
  return <section className="sm-layers" aria-label={"Symbol: " + type.name}>
    <header>
      <div><strong>{type.name}</strong><span>{level.name} · {symbolLooks(type)}</span></div>
      <button type="button" className="sm-layers-close" aria-label="Return to model" onClick={onClose}>×</button>
    </header>
    {type.what && <p>{type.what}.</p>}
    <p>{symbolInstaller(type)}.</p>
    <p>{count} on this level, from the legend on {type.source.sheet}. Found by its lines and letters; check it on the plan.</p>
    <div className="sm-layers-actions">
      {onPlan && <Button onClick={onPlan}>Open plan</Button>}
      {onLegend && <Button onClick={onLegend}>Open legend · {type.source.sheet}</Button>}
    </div>
  </section>;
}

/** The legends' symbols and how many of each the level's plan shows, to check against the sheets. */
export function SymbolsDetails({ level, types }: { level: SchematicLevel; types: SymbolType[] }) {
  if (!types.length) return null;
  const shown = (level.symbols ?? []).filter(symbol => !symbol.excluded);
  return <details><summary>Symbols · {types.length} in the legends · {shown.length} on this level</summary>
    <div className="sm-table-wrap"><table className="ui-table"><thead><tr><th>Symbol</th><th>What it is</th><th>Installed by</th><th>On this level</th></tr></thead><tbody>
      {types.map(type => <tr key={type.key}>
        <td><span className="sm-symbol-badge" style={{ background: symbolColor(type.trade) }}>{symbolBadge(type)}</span> {type.name}</td>
        <td>{type.what || "Named on the legend"} · {symbolLooks(type)}</td>
        <td>{symbolTradeName(type.trade) || "Not given"}{type.furnishedBy ? ` · furnished by ${symbolTradeName(type.furnishedBy)}` : ""}</td>
        <td>{shown.filter(symbol => symbol.type === type.key).length}</td>
      </tr>)}
    </tbody></table></div>
    <p>Read from the legends' drawings and found on the plan by their lines and letters, not by AI. Check them on the sheets.</p>
  </details>;
}
