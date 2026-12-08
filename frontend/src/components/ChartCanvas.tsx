import {currentTheme,themeChartColor,readableInk} from "../theme";
import { useEffect, useRef } from "react";
import {
  Chart, ArcElement, BarController, BarElement, CategoryScale, DoughnutController,
  Filler, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip,
  type ChartConfiguration,
} from "chart.js";

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController,
  Filler, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip);
Chart.defaults.font.family = "Figtree, Avenir, Arial, sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.font.weight = "bold";
Chart.defaults.color = "#7B868C";
Chart.defaults.plugins.tooltip.backgroundColor = "#090D46";
Chart.defaults.plugins.tooltip.padding = 11;
Chart.defaults.plugins.tooltip.cornerRadius = 12;
Chart.defaults.plugins.tooltip.displayColors = true;
Chart.defaults.plugins.tooltip.usePointStyle = true;

// Chart.js mutates nested options. Preserve callbacks, but never share mutable
// configuration trees with React or a subsequently created chart.
function copy<T>(value: T): T {
  if (typeof value === "string") return (value.includes("var(") ? themeChartColor(value) : value) as T;
  if (Array.isArray(value)) return value.map(copy) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)])) as T;
  return value;
}

export function chartConfig(config: ChartConfiguration): ChartConfiguration {
  const theme=currentTheme();
  Chart.defaults.color=theme.mutedText;
  Chart.defaults.plugins.tooltip.backgroundColor=theme.primary;
  Chart.defaults.plugins.tooltip.titleColor=readableInk(theme.primary);
  Chart.defaults.plugins.tooltip.bodyColor=readableInk(theme.primary);
  const fresh = copy(config);
  return { ...fresh, options: { ...fresh.options, responsive: false,
    maintainAspectRatio: false, animation: false, devicePixelRatio: window.devicePixelRatio || 1 } };
}

/** One owner of canvas size; filter updates cannot compete with Chart.js resizing. */
export function ChartCanvas({ config }: { config: ChartConfiguration | null }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<Chart | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const present = Boolean(config);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !present) return;
    let frame = 0;
    let disposed = false;
    const layout = () => {
      if (disposed) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      const next = configRef.current;
      if (!next || w < 8 || h < 8) return;
      if (!chartRef.current) chartRef.current = new Chart(canvas, chartConfig(next));
      const chart = chartRef.current;
      chart.options.devicePixelRatio = window.devicePixelRatio || 1;
      chart.resize(w, h);
      // A canvas resized during an update needs a complete synchronous redraw.
      chart.update("none");
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(host);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    layout();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [present]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!config || !chart) return;
    const fresh = chartConfig(config);
    // Controller type changes require a fresh instance. Series and filter changes
    // use the existing instance, including updated scale/tooltip callbacks.
    if ((chart.config as ChartConfiguration).type !== config.type) {
      chart.destroy();
      chartRef.current = new Chart(canvasRef.current!, fresh);
    } else {
      chart.data = fresh.data;
      chart.options = fresh.options || {};
    }
    const current = chartRef.current!;
    const host = hostRef.current!;
    if (host.clientWidth >= 8 && host.clientHeight >= 8) {
      current.resize(host.clientWidth, host.clientHeight);
      current.update("none");
    }
  }, [config]);

  return <div ref={hostRef} className="chart-host"><canvas ref={canvasRef} /></div>;
}

/**
 * Draws a chart off screen at a fixed print size and returns a PNG data URL, for PDF reports.
 * The chart is redrawn from its configuration (never a screenshot), so nothing is clipped by the
 * window or page size. Light print colours on a white background are used whatever the screen theme.
 */
export function renderChartImage(config: ChartConfiguration, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const base = chartConfig(config);
  const printColour = "#3A4046";
  const previous = Chart.defaults.color;
  Chart.defaults.color = printColour;
  const background = { id: "pdfBackground", beforeDraw(chart: Chart) {
    const ctx = chart.ctx; ctx.save(); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, chart.width, chart.height); ctx.restore();
  } };
  const chart = new Chart(canvas, { ...base, options: { ...base.options, devicePixelRatio: 2 }, plugins: [...(base.plugins || []), background] });
  try {
    chart.resize(width, height);
    chart.update("none");
    return chart.toBase64Image("image/png", 1);
  } finally {
    chart.destroy();
    Chart.defaults.color = previous;
  }
}
