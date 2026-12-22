/**
 * For the owner's look at the preview address only (DSN-132): four ways into the pages mode side
 * by side, chosen while the app runs. It leaves with the ways he does not choose.
 */
import { useState } from 'react';

import { chooseWay, chosenWay, type Way, WAYS } from './flight';

const NAMES: Record<Way, string> = {
  place: '1 Yerinden, birlikte',
  'place-ticks': '2 Yerinden, tık tık',
  deck: '3 Deste, birlikte',
  'deck-ticks': '4 Deste, tık tık',
};

export function WayChooser() {
  const [way, setWay] = useState(chosenWay);
  return (
    <div
      data-way-chooser=""
      style={{
        position: 'fixed',
        left: 16,
        bottom: 16,
        zIndex: 50,
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        padding: 6,
        borderRadius: 18,
        background: '#10203fe6',
        font: 'var(--type-small)',
      }}
    >
      {WAYS.map((w) => (
        <button
          key={w}
          type="button"
          aria-pressed={w === way}
          onClick={() => {
            chooseWay(w);
            setWay(w);
          }}
          style={{
            minHeight: 36,
            padding: '0 14px',
            border: 0,
            borderRadius: 12,
            background: w === way ? '#2f6fed' : 'transparent',
            color: '#fff',
            font: 'inherit',
            textAlign: 'left',
          }}
        >
          {NAMES[w]}
        </button>
      ))}
    </div>
  );
}
