import { useState } from 'react';
import type { ArtworkAsset } from './artwork';

type Rectangle = { x: number; y: number; width: number; height: number };
const frameFor = (asset: ArtworkAsset): Rectangle =>
  asset.frame ?? {
    x: 0,
    y: 0,
    width: asset.width,
    height: asset.height,
  };

function Layer({
  asset,
  className,
}: {
  asset: ArtworkAsset;
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  const [png, setPng] = useState(false);
  const frame = frameFor(asset);
  return failed ? (
    <span className="artwork-placeholder">Illustration unavailable</span>
  ) : (
    <div
      className={className}
      style={{
        inset: 'auto 0 0 auto',
        height: 'auto',
        aspectRatio: frame.width / frame.height,
        overflow: 'hidden',
      }}
    >
      <img
        src={!png && asset.webp ? asset.webp : asset.src!}
        alt=""
        style={{
          position: 'absolute',
          left: `${-100 * frame.x / frame.width}%`,
          top: `${-100 * frame.y / frame.height}%`,
          width: `${100 * asset.width / frame.width}%`,
          height: `${100 * asset.height / frame.height}%`,
        }}
        onError={() => {
          if (!png && asset.webp) setPng(true);
          else setFailed(true);
        }}
      />
    </div>
  );
}
export function AircraftArtwork({ asset }: { asset?: ArtworkAsset }) {
  return (
    <div
      className={
        'artwork-stage ' + (asset ? 'has-artwork' : 'awaiting-artwork')
      }
      aria-hidden="true"
    >
      {asset ? (
        <Layer key={asset.src} asset={asset} className="aircraft-layer" />
      ) : (
        <span className="artwork-placeholder">Illustration unavailable</span>
      )}
    </div>
  );
}
