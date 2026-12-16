import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, verifyNotationCandidate } from './notation-edition.mjs';
import { PILOT_SLUG, editions, NOTATION_ASSETS } from '../docs/notation/edition-descriptor.js';
import { supportedHands } from '../docs/notation/measure-card.js';
import { CARD_ENGRAVING_OPTIONS } from '../docs/notation/score-renderer.js';

const slug = process.argv[3] ?? PILOT_SLUG;
if (process.argv[2] !== '--write' || process.argv.length > 4 || !Object.hasOwn(editions,slug))
  throw Error('Usage: build-notation-descriptor.mjs --write [registered-slug]');
const {editionId,manifestSha256,version,preview} = editions[slug];
const root = resolve(dirname(fileURLToPath(import.meta.url)),'../docs');
const catalogPath = resolve(root,'pieces.json'), catalog = JSON.parse(await readFile(catalogPath,'utf8'));
const piece = catalog.find(p => p.id === slug), base = `scores/${slug}`;
if (!piece) throw Error('Score Piece missing');
const asset = async url => ({url,sha256:digest(await readFile(resolve(root,url)))});
const score = await asset(`${base}/score.musicxml`), manifest = await asset(`${base}/score-index.json`);
if (`sha256:${score.sha256}` !== editionId || manifest.sha256 !== manifestSha256) throw Error('Accepted score/index changed; never repin this edition');
const index = JSON.parse(await readFile(resolve(root,manifest.url),'utf8'));
const runtime = await asset('vendor/verovio/manifest.json');
const descriptor = {descriptorVersion:version,slug:piece.id,title:piece.label,editionId,score,manifest,
  renderer:{name:'verovio',version:'6.3.0',assetsManifestUrl:runtime.url,assetsManifestSha256:runtime.sha256},
  supportedHands,indexVersion:1,projectionVersion:version,preview,engraving:CARD_ENGRAVING_OPTIONS,
  cards:[...index.measures].reverse().map(m=>({cardId:m.measureId,measureId:m.measureId,previewMeasureId:m.nextMeasureId})),
  assets:await Promise.all(NOTATION_ASSETS.map(asset)),provenance:await asset(`${base}/provenance.json`)};
const bytes=Buffer.from(JSON.stringify(descriptor,null,2)+'\n'), url=`notation/editions/${slug}.v${version}.json`;
piece.notation={editionId,manifestSha256,version:`sha256:${digest(bytes)}`,descriptor:{url,sha256:digest(bytes)}};
// Validate the prospective files before writing either catalogue or descriptor.
await verifyNotationCandidate(piece,{root,readBytes:path=>path===url?bytes:readFile(resolve(root,path))});
await mkdir(resolve(root,'notation/editions'),{recursive:true});
await writeFile(resolve(root,url),bytes);await writeFile(catalogPath,JSON.stringify(catalog,null,2)+'\n');
console.log(JSON.stringify({slug:piece.id,editionId,notationVersion:piece.notation.version,cards:descriptor.cards.length}));
