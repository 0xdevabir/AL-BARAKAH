/**
 * The ground the doctors stand on: a river morning in Bangladesh, in the flat bright colours of a painted rickshaw plate.
 * `Land` goes behind the doctors, `Pond` in front of them. Both crop from the sides, so the middle holds up on a phone.
 */
export function Land() {
  return (
    <svg className="sc-land" viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {/* the far bank */}
      <path d="M0 214c70-30 130-8 190-22s90-40 170-26 120 30 210 12 120-34 220-20 150 34 240 14 130-36 220-22 140 30 210 14 100-14 140-6v220H0Z" fill="#3f9f86" />
      <path d="M0 262c120-26 210 4 330-8s190-26 320-10 210 20 330 0 240-20 340-4 190 10 280-4v170H0Z" fill="#1f8465" />
      {[70, 430, 690, 930, 1190, 1530].map((x, i) => <Palm key={x} x={x} y={262 - (i % 2) * 8} s={[1, 0.8, 0.72, 0.78, 1, 0.86][i]!} />)}
      <Hut x={210} y={250} /><Hut x={560} y={252} s={0.8} /><Hut x={1010} y={250} s={0.82} /><Hut x={1390} y={248} />
      {/* the river */}
      <path d="M0 286c260-16 520 10 800 2s560-14 800 0v170H0Z" fill="#8fd3ee" />
      <g stroke="#fff" strokeOpacity="0.65" strokeWidth="4" strokeLinecap="round">
        {[[60, 318, 90], [330, 338, 60], [610, 316, 70], [760, 350, 110], [960, 322, 60], [1180, 346, 100], [1420, 320, 80], [180, 366, 120], [1330, 372, 90]].map(([x, y, w]) => <path key={`${x}${y}`} d={`M${x} ${y}h${w}`} />)}
      </g>
      <Boat x={330} y={352} s={1.15} sail="#ffc02e" /><Boat x={655} y={330} s={0.6} sail="#fff" /><Boat x={985} y={332} s={0.62} sail="#ffc02e" /><Boat x={1330} y={350} s={1} sail="#fff" />
      {/* paddy, in strips */}
      <path d="M0 414c240-34 470-8 800-18s600-10 800 14v210H0Z" fill="#7cc242" />
      <path d="M0 470c300-34 560 0 860-14s520-14 740 10v160H0Z" fill="#4faa3c" />
      <path d="M0 532c280-26 600 4 880-8s500-10 720 6v96H0Z" fill="#2b8c3a" />
    </svg>
  );
}

function Palm({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke="#0f5f4a" strokeLinecap="round">
      <path d="M0 0c-6-50 4-90 2-140" strokeWidth="9" />
      <path d="M2-140c-26-22-52-16-66 8M2-140c-30-4-52 14-54 42M2-140c-8-26-30-40-52-36M2-140c26-22 52-16 66 8M2-140c30-4 52 14 54 42M2-140c8-26 30-40 52-36" strokeWidth="10" />
    </g>
  );
}

function Hut({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M8-34h84V8H8Z" fill="#f3d9a4" /><path d="M40-24h20V8H40Z" fill="#8a4b22" />
      <path d="M-8-30C10-44 22-66 30-70h40c8 4 20 26 38 40Z" fill="#c8542c" />
    </g>
  );
}

function Boat({ x, y, s, sail }: { x: number; y: number; s: number; sail: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M2-14V-132" stroke="#5a2f17" strokeWidth="5" strokeLinecap="round" />
      <path d="M8-128c44 14 58 62 44 104H8Z" fill={sail} /><path d="M8-92c30 0 42 4 50 14M8-60c30 0 42 2 50 8" stroke="#d8392b" strokeWidth="5" fill="none" />
      <path d="M-46-14c4-26 40-26 44 0Z" fill="#c98a3c" />
      <path d="M-96-24c30 16 160 16 196-4-14 30-40 42-72 42h-60c-30 0-52-12-64-38Z" fill="#7a3216" />
      <path d="M-84-12c40 12 140 12 172-2" stroke="#ffc02e" strokeWidth="4" fill="none" />
    </g>
  );
}

/** Water lilies, the national flower, on the pond at the doctors' feet. */
export function Pond() {
  return (
    <svg className="sc-pond" viewBox="0 0 1600 300" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      <path d="M0 40c160-34 330-12 520-22s300-14 470-2 380-18 610 14v280H0Z" fill="#1c7a35" />
      <path d="M0 74c190-26 390-8 600-16s330-6 500 0 330-8 500 10v240H0Z" fill="#0a5563" />
      {[[90, 120], [330, 104], [520, 142], [690, 108], [905, 112], [1090, 146], [1270, 106], [1500, 126]].map(([x, y], i) => (
        <path key={x} transform={`translate(${x} ${y}) scale(${i % 2 ? 1 : 1.25} 1)`} d="M0 0 58-9A62 17 0 1 1 40-14Z" fill={i % 2 ? '#2fa35a' : '#1f8a4c'} />
      ))}
      {[[150, 106, 1], [440, 112, 0.8], [628, 116, 0.9], [972, 118, 0.95], [1190, 112, 0.8], [1420, 112, 1.05]].map(([x, y, s], i) => <Shapla key={x} x={x!} y={y!} s={s!} pink={i % 2 === 1} />)}
    </svg>
  );
}

function Shapla({ x, y, s, pink }: { x: number; y: number; s: number; pink: boolean }) {
  const petal = 'M0 0C-13-20-11-44 0-60 11-44 13-20 0 0Z';
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {[-78, 78, -52, 52].map((a) => <path key={a} d={petal} transform={`rotate(${a})`} fill={pink ? '#f07f9c' : '#dbe9f5'} />)}
      {[-28, 28, 0].map((a) => <path key={a} d={petal} transform={`rotate(${a})`} fill={pink ? '#ffb3c4' : '#fff'} />)}
      <ellipse cy="-9" rx="13" ry="8" fill="#ffc02e" />
    </g>
  );
}
