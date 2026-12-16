import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { supportedHands } from '../docs/notation/measure-card.js';
import { publicAssetPath, verifyNotationDescriptor, verifyProjectorHands } from '../docs/notation/edition-descriptor.js';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function validateNotationFiles(piece, { root, readBytes = path => readFile(resolve(root,path)) }) {
  const pointer = piece.notation;
  if (!pointer || !publicAssetPath(pointer.descriptor?.url) || pointer.version !== `sha256:${pointer.descriptor.sha256}`)
    throw Error('Invalid notation complete-version pointer');
  const verified = async (path, expected) => {
    if (!publicAssetPath(path)) throw Error('Invalid public asset path');
    const bytes = await readBytes(path);
    if (digest(bytes) !== expected) throw Error(`Changed notation asset: ${path}`);
    return bytes;
  };
  const descriptor = JSON.parse(await verified(pointer.descriptor.url,pointer.descriptor.sha256));
  const index = JSON.parse(await verified(descriptor.manifest?.url,descriptor.manifest?.sha256));
  const rendererManifest = JSON.parse(await verified(descriptor.renderer?.assetsManifestUrl,descriptor.renderer?.assetsManifestSha256));
  verifyNotationDescriptor(piece,descriptor,index,rendererManifest);
  await verified(descriptor.score.url,descriptor.score.sha256);
  await verified(descriptor.provenance.url,descriptor.provenance.sha256);
  for (const asset of descriptor.assets) {
    const bytes = await verified(asset.url,asset.sha256);
    if (asset.url === 'notation/measure-card.js' && descriptor.supportedHands !== undefined) {
      // Only the reviewed projector can attest to these hand choices. Candidate
      // roots may contain a separately hashed older projector at the same URL.
      const reviewed = await readFile(new URL('../docs/notation/measure-card.js', import.meta.url));
      if (!reviewed.equals(bytes)) throw Error('Unrecognized projector for declared hand choices');
      verifyProjectorHands(descriptor,supportedHands);
    }
  }
  const folder = descriptor.renderer.assetsManifestUrl.slice(0,descriptor.renderer.assetsManifestUrl.lastIndexOf('/')+1);
  for (const asset of rendererManifest.files) {
    const bytes = await verified(folder+asset.path,asset.sha256);
    if (bytes.length !== asset.bytes) throw Error(`Wrong renderer asset size: ${asset.path}`);
  }
  return { version:pointer.version, descriptor, index, rendererManifest };
}
