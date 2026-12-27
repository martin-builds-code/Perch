import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { ArtworkPlacement } from '../../src/artwork.js';

const fileLimit = 1024 * 1024;
const pixelLimit = 4096 * 1024;
const base64 = /^[A-Za-z0-9+/]+={0,2}$/;
const checksum = /^[a-f0-9]{64}$/;

async function decode(value: unknown, digest: unknown, format: 'png'|'webp') {
  if (typeof value !== 'string' || value.length > Math.ceil(fileLimit/3)*4 ||
      value.length % 4 || !base64.test(value) || typeof digest !== 'string' || !checksum.test(digest)) {
    throw Error('invalid-image');
  }
  const image = Buffer.from(value,'base64');
  if (image.length > fileLimit || image.toString('base64') !== value ||
      createHash('sha256').update(image).digest('hex') !== digest) throw Error('invalid-image');
  const decoder = sharp(image,{limitInputPixels:pixelLimit,failOn:'warning'});
  const metadata = await decoder.metadata();
  if (metadata.format !== format || !metadata.hasAlpha || (metadata.pages ?? 1) !== 1 ||
      metadata.orientation && metadata.orientation !== 1 ||
      !metadata.width || !metadata.height || metadata.width < 64 || metadata.height < 32 ||
      metadata.width > 4096 || metadata.height > 4096 ||
      Math.abs(metadata.width-2*metadata.height)>1) throw Error('invalid-image');
  return decoder.toColourspace('srgb').raw({depth:'uchar'}).toBuffer({resolveWithObject:true});
}

export async function verifyVariants(input: Record<string,unknown>) {
  const png = await decode(input.png,input.pngSha256,'png');
  const webp = await decode(input.webp,input.webpSha256,'webp');
  const {width,height,channels}=png.info;
  if (channels!==4 || webp.info.channels!==4 || width!==webp.info.width || height!==webp.info.height)
    throw Error('variant-mismatch');

  let left=width, right=-1, top=height, bottom=-1, transparent=0, opaque=0;
  const bands = Array.from({length:24},()=>[width,-1]);
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      const offset=(y*width+x)*4+3;
      const alpha=png.data[offset];
      if (alpha!==webp.data[offset]) throw Error('alpha-mismatch');
      if (alpha===0) transparent++;
      if (alpha>=224) opaque++;
      if (alpha<24) continue;
      left=Math.min(left,x);
      right=Math.max(right,x);
      top=Math.min(top,y);
      bottom=Math.max(bottom,y);
      const band=bands[Math.floor(y*24/height)];
      band[0]=Math.min(band[0],x);
      band[1]=Math.max(band[1],x);
    }
  }
  if (transparent<width*height*0.02 || opaque<width*height*0.01 ||
      right-left<width*0.2 || bottom-top<height*0.1) throw Error('invalid-alpha');
  const frame={x:left,y:top,width:right-left+1,height:bottom-top+1};
  const alphaBands=bands.map(([lo,hi])=>hi<lo?null:[Math.floor(lo*1000/width),Math.ceil((hi+1)*1000/width)]);
  return {width,height,frame,alphaBands};
}

export function readPlacement(value: unknown): ArtworkPlacement | undefined {
  if (!value || typeof value !== 'object') return;
  const {width, left, top} = value as Partial<ArtworkPlacement>;
  if (typeof width !== 'number' || !Number.isFinite(width) || width<160 || width>820 ||
      typeof top !== 'number' || !Number.isFinite(top) || top<0 || top>215 ||
      typeof left !== 'number' || !Number.isFinite(left) || left<0 || left>200) return;
  return {width,left,top};
}
