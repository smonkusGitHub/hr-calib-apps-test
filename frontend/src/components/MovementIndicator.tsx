import type { CSSProperties } from "react";
import type { Movement } from "../selectors";

/**
 * Year-on-year movement shown on employee cards: ▲ n / ▼ n in green or orange, and a compact blue
 * "=" status badge when nothing changed. The tooltip explains the movement and the accessible
 * label reads "No change", "Up 1" or "Down 1".
 */
export function MovementIndicator({ movement, fontSize = 12, style }: { movement: Movement; fontSize?: number; style?: CSSProperties }) {
  const unchanged = movement.d === 0;
  return <span role="img" title={movement.tooltip} aria-label={movement.ariaLabel}
    className={unchanged ? "movement-no-change" : undefined}
    style={{ fontSize, lineHeight: "14px", fontWeight: 750, color: movement.varColor, ...(unchanged ? { background: movement.varBg } : {}), ...style }}>
    {movement.trend}
  </span>;
}
