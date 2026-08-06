const R1 = 8;
const R2 = 24;
const R3 = 40;

function pt(R, angle_deg) {
  const rad = angle_deg * Math.PI / 180;
  // Use 3 decimal places for precision
  return {
    x: (50 + R * Math.cos(rad)).toFixed(3),
    y: (50 + R * Math.sin(rad)).toFixed(3)
  };
}

let p2_start = pt(R2, 30);
let p2_end = pt(R2, 270);
let p2 = `M ${p2_start.x} ${p2_start.y} A ${R2} ${R2} 0 1 1 ${p2_end.x} ${p2_end.y}`;

let p3_start = pt(R3, 75);
let p3_end = pt(R3, 195);
let p3 = `M ${p3_start.x} ${p3_start.y} A ${R3} ${R3} 0 0 1 ${p3_end.x} ${p3_end.y}`;

let arm_start = pt(R1, 330);
let arm_end = pt(R3, 330);
let arc_end = pt(R3, 285);
let sweep = `M ${arm_start.x} ${arm_start.y} L ${arm_end.x} ${arm_end.y} A ${R3} ${R3} 0 0 0 ${arc_end.x} ${arc_end.y}`;

let dot1 = pt(R3, 225);
let dot2 = pt(R3, 45);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g stroke="#6366F1" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="50" cy="50" r="${R1}" />
    <path d="${p2}" />
    <path d="${p3}" />
    <path d="${sweep}" />
    <path d="M ${dot1.x} ${dot1.y} L ${dot1.x} ${dot1.y}" />
    <path d="M ${dot2.x} ${dot2.y} L ${dot2.x} ${dot2.y}" />
  </g>
</svg>`;

console.log(svg);
