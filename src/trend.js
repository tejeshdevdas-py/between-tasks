export function trendGeometry(counts) {
  const baseline = 88;
  const height = 70;
  const maximum = Math.max(1, ...counts);
  const positions = counts.map((count, index) => {
    const x = 50 + index * 100;
    const y = baseline - (count / maximum) * height;
    return `${x},${Number(y.toFixed(2))}`;
  });
  const points = positions.join(' ');
  return {
    points,
    area: `M${points} L650,${baseline} L50,${baseline} Z`,
    end: `M${positions[6]} h.01`
  };
}
