import { Line, LineChart, ResponsiveContainer, XAxis } from 'recharts';

const tick = { fontSize: 11, fill: 'rgb(var(--muted))' };

// A picture only: AnnualReport says the same in words.
export default function TrendLine({ points }: { points: { label: string; cents: number }[] }) {
  return (
    <div aria-hidden="true">
      <ResponsiveContainer width="100%" height={160} initialDimension={{ width: 320, height: 160 }}>
        <LineChart data={points} accessibilityLayer={false} margin={{ top: 8, right: 8, left: 8 }}>
          <XAxis dataKey="label" tick={tick} tickLine={false} />
          <Line dataKey="cents" stroke="rgb(var(--accent))" strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
