import { useId } from "react";
import type { Vehicle } from "./demo";

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 97)`}>
      <circle r="13" fill="#101c2e" />
      <circle r="11" stroke="#455568" strokeWidth="1.2" fill="#1b2739" />
      <circle r="7" fill="#eef3f9" />
      <circle r="5.7" fill="#8da0b5" />
      <circle r="2.6" fill="#3a4b60" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <circle key={a} r="0.9" cx="4.2" transform={`rotate(${a})`} fill="#203348" />
      ))}
    </g>
  );
}

export function VehicleArt({ vehicle: { kind, paint } }: { vehicle: Vehicle }) {
  const uid = useId().replaceAll(":", "");
  const fill = (name: string) => `url(#${uid}-${name})`;
  const long = kind === "container" || kind === "tanker" || kind === "flatbed";
  const van = kind === "van";
  const end = long ? 265 : 238;
  return (
    <svg className="vehicle-art" aria-hidden viewBox="0 0 300 125" fill="none">
      <defs>
        <linearGradient id={uid + "-silver"} x2="0" y2="1">
          <stop stopColor="#bdcddd" />
          <stop offset=".25" stopColor="#fff" />
          <stop offset=".5" stopColor="#e5ecf3" />
          <stop offset=".78" stopColor="#9cb0c5" />
          <stop offset="1" stopColor="#5b728e" />
        </linearGradient>
        <linearGradient id={uid + "-body"} x2=".1" y2="1">
          <stop stopColor="white" stopOpacity=".4" />
          <stop offset=".24" stopColor="white" stopOpacity=".04" />
          <stop offset=".78" stopColor="#10243f" stopOpacity=".09" />
          <stop offset="1" stopColor="#0e213c" stopOpacity=".45" />
        </linearGradient>
        <linearGradient id={uid + "-glass"} x2="1" y2="1">
          <stop stopColor="#7d9bb8" />
          <stop offset=".45" stopColor="#3c5872" />
          <stop offset=".46" stopColor="#263c55" />
          <stop offset="1" stopColor="#122339" />
        </linearGradient>
        <radialGradient id={uid + "-shadow"}>
          <stop stopColor="#31496a" stopOpacity=".42" />
          <stop offset="1" stopColor="#31496a" stopOpacity="0" />
        </radialGradient>
        <pattern id={uid + "-rib"} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M1 0v8" stroke="#032a55" strokeOpacity=".32" strokeWidth="2.5" />
          <path d="M3 0v8" stroke="white" strokeWidth="1.4" strokeOpacity=".24" />
        </pattern>
        <path id={uid + "-cab"} d="M25 87V64l8-25q1-4 6-4h41v49H66q-15-9-24 4z" />
      </defs>
      <ellipse cx="150" cy="109" rx={van ? 107 : long ? 144 : 127} ry="7" fill={fill("shadow")} />
      {van ? (
        <g transform="translate(26 1)">
          <path d="M24 91v-8q0-6 7-9l26-9 26-26q3-3 10-3h118q7 0 7 7l4 45-2 9H27z" fill={paint} />
          <path
            d="M24 91v-8q0-6 7-9l26-9 26-26q3-3 10-3h118q7 0 7 7l4 45-2 9H27z"
            fill={fill("body")}
          />
          <path
            d="M65 66l20-23q2-2 6-2h13v25z"
            fill={fill("glass")}
            stroke="#152b42"
            strokeWidth="2"
          />
          <path d="M61 68v9m13 16h35V39m5 26h94V42h-94v48h87" stroke="#0f253a" strokeOpacity=".4" />
          <path d="M120 46h85v15h-85z" fill="#fff" opacity=".06" />
          <path d="M24 88h200v9H24z" fill="#283c51" />
          <path d="M32 77h12l-7 6H26z" fill="#f5f7ed" />
          <path d="M214 70h6v14h-6z" fill="#be3946" />
          <path d="M97 71h6m13 0h6M64 64v6h-5" stroke="#15293d" strokeWidth="3" />
          <Wheel x={57} />
          <Wheel x={186} />
        </g>
      ) : (
        <g transform={long ? "translate(5)" : "translate(18)"}>
          <rect x="29" y="82" width={end - 30} height="12" rx="3" fill="#1b2c41" />
          <rect x="76" y="84" width="35" height="14" rx="3" fill={fill("silver")} />
          <path d="M82 84v14m23-14v14" stroke="#3f576c" strokeWidth="2" />
          <path
            d={`M116 89h${long ? 71 : 39}m0 7h-${long ? 71 : 39}`}
            stroke="#738da7"
            strokeWidth="3"
          />
          <path d={`M83 80h${end - 83}v6H83z`} fill="#394e68" />
          <path d={`M85 82h${end - 86}`} stroke="#eab24c" strokeWidth="2" strokeDasharray="8 25" />
          {kind === "container" && (
            <g>
              <rect x="86" y="22" width="180" height="58" rx="2" fill={paint} />
              <rect x="86" y="22" width="180" height="58" rx="2" fill={fill("body")} />
              <rect x="90" y="26" width="172" height="50" fill={fill("rib")} />
              <path d="M89 25h174M89 76h174" stroke="#122f59" strokeOpacity=".55" />
              <path d="M89 24v54m174-54v54" stroke="#183c6c" strokeWidth="3" />
              <path d="M248 30h10m-10 3h10m-10 3h7" stroke="white" opacity=".72" />
            </g>
          )}
          {kind === "tanker" && (
            <g>
              <path d="M114 27v-5h16v5m80 0v-5h16v5m-125 6h144" stroke="#536e85" strokeWidth="3" />
              <rect
                x="87"
                y="27"
                width="179"
                height="52"
                rx="24"
                fill={fill("silver")}
                stroke="#8ea6bc"
              />
              <path d="M88 55h177" stroke={paint} strokeWidth="8" />
              <path d="M89 61h175" stroke="#153e50" strokeWidth="1.5" />
              {[111, 150, 202, 242].map((x) => (
                <path key={x} d={`M${x} 27v52`} stroke="#647d92" strokeWidth="2" />
              ))}
              <path
                d="M229 27v53m11-53v53m-10-48h10m-10 7h10m-10 7h10m-10 7h10m-10 7h10m-10 7h10m-10 7h10"
                stroke="#566c7e"
                strokeWidth="1.8"
              />
            </g>
          )}
          {kind === "flatbed" && (
            <g>
              <path d="M88 38v37h177" stroke="#344f67" strokeWidth="5" />
              <path d="M90 45h8v27m-8-20h8m-8 8h8m-8 8h8" stroke="#49647f" strokeWidth="2" />
              <path d="M86 76h180" stroke={paint} strokeWidth="7" />
              {[98, 130, 162, 194, 226, 258].map((x) => (
                <rect key={x} x={x} y="74" width="4" height="6" fill="#865a21" />
              ))}
            </g>
          )}
          {!long && (
            <g>
              <rect x="85" y="20" width="154" height="60" rx="2" fill="#e5ecf3" stroke="#889cb2" />
              <rect x="86" y="21" width="152" height="58" fill={fill("body")} />
              <path d="M89 22v55h146V22z" stroke="#9badc0" />
              {kind === "reefer" ? (
                <g>
                  <path d="M84 23H68v29h16z" fill="#d7e3f0" stroke="#7d96ad" />
                  <path d="M71 26h10m-10 3h10m-10 3h10" stroke="#496179" />
                  <path d="M91 66h142" stroke={paint} strokeWidth="5" />
                </g>
              ) : (
                <path d="M91 62h142m-142 6h142" stroke={paint} strokeWidth="3" />
              )}
              <path d="M232 27h6m-6 22h6m-6 23h6" stroke="#586b81" strokeWidth="3" />
            </g>
          )}
          <path d="M35 38q5-14 34-14v14z" fill={kind === "container" ? "#dee8f4" : paint} />
          <use href={"#" + uid + "-cab"} fill={kind === "container" ? "#f8fafc" : paint} />
          <use href={"#" + uid + "-cab"} fill={fill("body")} />
          <path
            d="M30 60l6-20h8l-3 20zm16 0 3-20h19v20z"
            fill={fill("glass")}
            stroke="#21364d"
            strokeWidth="1.6"
          />
          <path d="M45 64h24v14H45z" stroke="#162d45" strokeOpacity=".32" />
          <path d="M72 38v42m5-40v39" stroke="#0f253a" strokeOpacity=".2" />
          <path d="M25 65h12v11H25zM61 64h6v2h-6z" fill="#34485c" />
          <path d="M25 68h12m-12 4h12" stroke="#879eb4" />
          <path d="M44 58h-8V46h3" stroke="#23374e" strokeWidth="2.8" />
          <path d="M22 85h20v9H22z" fill="#334456" />
          <path d="M25 80h10v4H25z" fill="#fff7df" />
          <path d="M25 80h3v4h-3z" fill="#f59e0b" />
          <path d="M40 93q4-22 29-10l5 9" stroke="#132639" strokeWidth="5" />
          <rect x={end - 7} y="86" width="6" height="8" fill="#a02d31" />
          <Wheel x={56} />
          <Wheel x={end - 26} />
          {long && <Wheel x={end - 55} />}
        </g>
      )}
    </svg>
  );
}
