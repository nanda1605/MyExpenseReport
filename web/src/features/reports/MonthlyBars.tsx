import { Bar, BarChart, ResponsiveContainer, XAxis } from 'recharts';

interface Props {
  points: { label: string; income: number; expense: number }[];
}

const tick = { fontSize: 11, fill: 'rgb(var(--muted))' };

// A picture only: AnnualReport says the same in words.
export default function MonthlyBars({ points }: Props) {
  return (
    <div aria-hidden="true">
      <ResponsiveContainer width="100%" height={180} initialDimension={{ width: 320, height: 180 }}>
        <BarChart data={points} accessibilityLayer={false}>
          <XAxis dataKey="label" tick={tick} tickLine={false} />
          <Bar dataKey="income" fill="rgb(var(--income))" isAnimationActive={false} />
          <Bar dataKey="expense" fill="rgb(var(--expense))" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
