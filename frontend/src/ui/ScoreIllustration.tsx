// Decorative artwork for the empty room, independent of any playable score.
export function ScoreIllustration() {
  return (
    <svg className="score-art" viewBox="0 0 560 296" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#829fbb" stopOpacity=".24" />
          <stop offset=".76" stopColor="#829fbb" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="paper">
          <stop stopColor="#fcfaf5" />
          <stop offset=".76" stopColor="#faf6ec" />
          <stop offset="1" stopColor="#d7d1c4" />
        </linearGradient>
        <path id="pine" d="M0 0 -3 13 -1 12 -6 22 -3 21 -9 33 -5 31 -11 43 -2 41 -1 49 1 49 2 41 10 43 5 31 8 33 3 21 5 22 1 12 3 13Z" />
        <path id="star" d="M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10" />
        <g id="note" fill="currentColor">
          <ellipse rx="7" ry="4.8" transform="rotate(-25)" />
          <path d="M4.6-2V-32H6.7V-2Z" />
        </g>
        <g id="page">
          <path d="M280 270Q224 242 131 250L156 139Q232 129 280 164Z" fill="#1e3a5f" />
          <path d="M280 264Q236 238 138 245L159 134Q238 131 280 162Z" fill="#e1d9c9" stroke="#1e3a5f" strokeWidth="1.5" />
          <path d="M280 261Q221 230 144 241L164 132Q237 124 280 162Z" fill="#fbf8ef" stroke="#526982" />
          <path d="M280 259Q231 224 151 237L172 124Q233 118 280 161Z" fill="url(#paper)" stroke="#1e3a5f" strokeWidth="1.6" />
        </g>
        <g id="staff" stroke="#415873" strokeWidth="1" opacity=".8">
          {[0, 4, 8, 12, 16].map(y => (
            <path key={y} transform={`translate(0 ${y})`} d="M183 150Q225 148 265 174" />
          ))}
        </g>
      </defs>

      <circle cx="280" cy="170" r="152" fill="url(#sky)" />
      <circle cx="370" cy="89" r="48" fill="#e5b15f" />
      <path d="M56 199 135 137 159 149 199 111 257 145 307 107 339 126 391 81 458 149 477 137 525 199Z" fill="#bacbd5" />
      <path d="M391 81 370 126 391 116 425 153 468 159Z" fill="#95aec3" />
      <path d="M35 213Q97 173 151 179L211 153 285 185Q335 163 369 160L447 124 500 177 530 214Z" fill="#7998b2" />
      <path d="M22 229Q90 202 103 173Q148 190 185 183L358 198Q414 194 476 159Q488 185 543 229Z" fill="#47698b" />
      <g fill="#294965">
        <path d="M9 233Q75 202 157 208L185 218 408 209Q473 198 551 233Q288 248 9 233" />
        <use href="#pine" transform="translate(66 173) scale(.93)" />
        <use href="#pine" transform="translate(85 143) scale(1.6)" />
        <use href="#pine" transform="translate(105 164) scale(1.2)" />
        <use href="#pine" transform="translate(128 179) scale(.78)" />
        <use href="#pine" transform="translate(437 168) scale(1.1)" />
        <use href="#pine" transform="translate(458 135) scale(1.8)" />
        <use href="#pine" transform="translate(478 158) scale(1.38)" />
        <use href="#pine" transform="translate(496 180) scale(.84)" />
      </g>
      <g stroke="currentColor" strokeWidth="1.3" opacity=".48">
        {[0, 8, 16, 24, 32].map(y => (
          <path key={y} transform={`translate(0 ${y})`} d="M69 93C173 6 236 164 390 58Q429 31 471 43" />
        ))}
      </g>
      <use href="#note" transform="translate(123 88) rotate(10)" />
      <g transform="translate(186 104) rotate(10)">
        <use href="#note" />
        <use href="#note" x="27" y="-2" />
        <path d="M5-32 33.6-34V-28L5-26Z" fill="currentColor" />
      </g>
      <use href="#note" transform="translate(272 117) rotate(-7) scale(1.25)" />
      <use href="#note" transform="translate(347 91) rotate(7) scale(.91)" />
      <g fill="#c98a2e">
        <use href="#star" x="81" y="52" />
        <use href="#star" x="241" y="39" />
        <use href="#star" x="482" y="94" />
        <circle cx="140" cy="32" r="2.5" />
        <circle cx="223" cy="54" r="2" />
        <circle cx="465" cy="105" r="2.5" />
      </g>
      <ellipse cx="280" cy="272" rx="150" ry="6" fill="currentColor" opacity=".1" />
      <use href="#page" />
      <use href="#page" transform="translate(560 0) scale(-1 1)" />
      <g color="#1e3a5f">
        {[0, 1, 2].map(row => (
          <g key={row} transform={`translate(${-5 * row} ${27 * row})`}>
            <use href="#staff" />
            <use href="#staff" transform={`translate(${560 + 10 * row} 0) scale(-1 1)`} />
            <use href="#note" transform={`translate(191 ${161 - row * 2}) scale(.41)`} />
            <use href="#note" transform={`translate(207 ${157 + row * 3}) scale(.41)`} />
            <use href="#note" transform="translate(224 165) scale(.41)" />
            <use href="#note" transform={`translate(248 ${174 + row * 3}) scale(.41)`} />
            <g transform={`translate(${10 * row} 0)`}>
              <use href="#note" transform="translate(304 176) scale(.41)" />
              <use href="#note" transform={`translate(319 ${171 - row * 2}) scale(.41)`} />
              <use href="#note" transform={`translate(341 ${157 + row * 2}) scale(.41)`} />
              <use href="#note" transform="translate(360 161) scale(.41)" />
            </g>
          </g>
        ))}
      </g>
      <path d="M374 214 385 212 394 265 386 260 381 269Z" fill="#cc8e37" />
    </svg>
  )
}
