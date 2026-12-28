import { Pie, PieChart } from 'recharts';

export interface Slice {
  id: string;
  name: string;
  cents: number;
  color: string;
}

const SIZE = 200;

// A picture only: CategoryList below says the same in words.
export default function DonutChart({ slices }: { slices: Slice[] }) {
  return (
    <div aria-hidden="true" className="flex justify-center">
      <PieChart width={SIZE} height={SIZE} accessibilityLayer={false}>
        <Pie
          data={slices.map((slice) => ({ ...slice, fill: slice.color }))}
          dataKey="cents"
          nameKey="name"
          innerRadius={60}
          outerRadius={95}
          startAngle={90}
          endAngle={-270}
          stroke="none"
          isAnimationActive={false}
          rootTabIndex={-1}
        />
      </PieChart>
    </div>
  );
}
