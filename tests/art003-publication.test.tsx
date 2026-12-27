import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import sharp from 'sharp';
import { readPlacement, verifyVariants } from '../server/art003/upload';

async function pair(width=120,height=60,transparent=true) {
  const rgba=Buffer.alloc(width*height*4);
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const offset=4*(y*width+x);
    rgba[offset]=120;
    rgba[offset+1]=100;
    rgba[offset+2]=50;
    rgba[offset+3]=!transparent||(x>=20&&x<width-20&&y>=12&&y<height-12)?255:0;
  }
  const input=sharp(rgba,{raw:{width,height,channels:4}});
  const png=await input.clone().png().toBuffer();
  const webp=await input.webp({lossless:true}).toBuffer();
  return {png:png.toString('base64'),webp:webp.toString('base64'),
    pngSha256:createHash('sha256').update(png).digest('hex'),
    webpSha256:createHash('sha256').update(webp).digest('hex')};
}
void test('validates decoded image pairs and derives silhouette from alpha',async()=>{
  const geometry=await verifyVariants(await pair());
  assert.deepEqual(geometry.frame,{x:20,y:12,width:80,height:36});
  assert.equal(geometry.alphaBands.length,24);
  assert.equal(geometry.alphaBands[0],null);
  assert.ok(geometry.alphaBands[12]);
});
void test('rejects mislabeled, incomplete, opaque, oversized and incompatible pairs',async()=>{
  const valid=await pair();
  const another=await pair(128,64);
  const corrupt=Buffer.from('not an image');
  const broken={...valid,png:corrupt.toString('base64'),
    pngSha256:createHash('sha256').update(corrupt).digest('hex')};
  for (const data of [
    broken,{...valid,png:valid.webp,pngSha256:valid.webpSha256},{...valid,webp:undefined},
    {...valid,pngSha256:'0'.repeat(64)}, {...valid,png:'A'.repeat(1_400_000)},
    {...valid,webp:another.webp,webpSha256:another.webpSha256},
    await pair(120,60,false),await pair(120,59),
  ]) await assert.rejects(verifyVariants(data));
  assert.deepEqual(readPlacement({width:600,left:2,top:20}),{width:600,left:2,top:20});
  assert.equal(readPlacement({width:1000,left:0,top:0}),undefined);
});
