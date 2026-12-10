
import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

import type { Telemetry } from "./useTelemetry";

interface Props {
  title: string;
  samples: Telemetry[];
  fields: [string, string, string];
  unit: string;
}

export default function SignalChart({
  title,
  samples,
  fields,
  unit,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<uPlot | null>(null);

  useEffect(() => {
    if (!container.current) return;

    const options: uPlot.Options = {
      width: container.current.clientWidth,
      height: 240,

      scales: {
        x: { time: false },
      },

      axes: [
        {
          label: "Device time (s)",
          stroke: "#94a3b8",
          grid: { stroke: "#263244" },
        },
        {
          label: unit,
          stroke: "#94a3b8",
          grid: { stroke: "#263244" },
        },
      ],

      series: [
        {},
        {
          label: fields[0].toUpperCase(),
          stroke: "#38bdf8",
          width: 1.5,
        },
        {
          label: fields[1].toUpperCase(),
          stroke: "#f59e0b",
          width: 1.5,
        },
        {
          label: fields[2].toUpperCase(),
          stroke: "#22c55e",
          width: 1.5,
        },
      ],
    };

    chart.current = new uPlot(
      options,
      [[], [], [], []],
      container.current
    );

    const observer = new ResizeObserver(() => {
      if (container.current) {
        chart.current?.setSize({
          width: container.current.clientWidth,
          height: 240,
        });
      }
    });

    observer.observe(container.current);

    return () => {
      observer.disconnect();
      chart.current?.destroy();
      chart.current = null;
    };
  }, [unit, fields]);

  useEffect(() => {
    if (!chart.current) return;

    const data: uPlot.AlignedData = [
      samples.map((s) => s.deviceTimeUs / 1e6),
      samples.map((s) => Number(s.payload[fields[0]])),
      samples.map((s) => Number(s.payload[fields[1]])),
      samples.map((s) => Number(s.payload[fields[2]])),
    ];

    chart.current.setData(data);
  }, [samples, fields]);

  return (
    <section className="panel">
      <h3>{title}</h3>
      <div ref={container} />
    </section>
  );
}
