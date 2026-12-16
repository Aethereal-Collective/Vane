import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";

const HWM_DATA = [
  { step: "Deposit", price: 1.0, hwm: 1.0, zone: "Baseline" },
  { step: "Q1", price: 1.04, hwm: 1.04, zone: "10% Profit Fee" },
  { step: "Q2", price: 1.08, hwm: 1.08, zone: "10% Profit Fee" },
  { step: "Dip", price: 1.03, hwm: 1.08, zone: "0% Fee (Below HWM)" },
  { step: "Recovery", price: 1.07, hwm: 1.08, zone: "0% Fee (Below HWM)" },
  { step: "New High", price: 1.12, hwm: 1.12, zone: "10% Profit Fee" },
];

export function AnimatedHwmChart() {
  return (
    <Card>
      <CardHeader className="border-b border-[var(--border)] pb-4">
        <CardTitle className="text-lg">High-Water Mark Fees</CardTitle>
      </CardHeader>

      <CardContent className="p-5">
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={HWM_DATA} margin={{ top: 16, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="step"
                tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
                axisLine={{ stroke: "var(--border)" }}
                tickLine={false}
              />
              <YAxis
                domain={[0.98, 1.15]}
                tickFormatter={(v: number) => `$${v.toFixed(2)}`}
                tick={{ fill: "var(--muted)", fontSize: 11, fontFamily: "JetBrains Mono" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                wrapperStyle={{ zIndex: 30 }}
                contentStyle={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--border-strong)",
                  borderRadius: 8,
                  fontSize: 12,
                  fontFamily: "JetBrains Mono",
                  color: "var(--fg)",
                  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
                }}
                itemStyle={{ color: "var(--fg)", fontWeight: 600 }}
                labelStyle={{ color: "var(--muted)", marginBottom: 2 }}
                formatter={(val, name) => [
                  `$${Number(val ?? 0).toFixed(2)}`,
                  name === "price" ? "Share Price" : "High-Water Mark",
                ]}
              />
              <Area
                type="monotone"
                dataKey="price"
                stroke="var(--accent)"
                strokeWidth={2.5}
                fill="var(--accent-soft)"
                isAnimationActive={false}
              />
              <Line
                type="stepAfter"
                dataKey="hwm"
                stroke="var(--warning)"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
