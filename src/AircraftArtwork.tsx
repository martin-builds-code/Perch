import type { ArtworkAttempt } from './displayArtwork';

export function AircraftArtwork({
  attempt,
  onError,
}: {
  attempt?: ArtworkAttempt;
  onError: () => void;
}) {
  const asset = attempt?.asset;
  const frame = asset?.frame ?? (asset && { x: 0, y: 0, width: asset.width, height: asset.height });
  return (
    <div
      className="artwork-stage has-artwork"
      aria-hidden="true"
      data-artwork={attempt ? attempt.generic ? 'generic' : 'specific' : 'placeholder'}
    >
      {attempt && asset && frame ? (
        <div
          className="aircraft-layer"
          style={{
            inset: 'auto 0 0 auto',
            height: 'auto',
            aspectRatio: frame.width / frame.height,
            overflow: 'hidden',
          }}
        >
          <img
            key={attempt.url}
            src={attempt.url}
            alt=""
            style={{
              position: 'absolute',
              left: `${-100 * frame.x / frame.width}%`,
              top: `${-100 * frame.y / frame.height}%`,
              width: `${100 * asset.width / frame.width}%`,
              height: `${100 * asset.height / frame.height}%`,
            }}
            onError={onError}
          />
        </div>
      ) : <span className="artwork-placeholder" />}
    </div>
  );
}
