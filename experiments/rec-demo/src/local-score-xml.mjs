// MuseScore includes this standard external declaration in its original exports.
// Omit it from parser input so the offline viewers never need a DTD.
const museScoreDeclaration = '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">';

export function prepareMusicXMLForLocalParsing(source) {
  const prolog = source.match(/^\s*(?:<\?xml\s[^?]*\?>\s*)?/)[0];
  const body = source.slice(prolog.length);
  const xml = body.startsWith(museScoreDeclaration) ? prolog + body.slice(museScoreDeclaration.length) : source;
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('Unsupported MusicXML declarations.');
  return xml;
}
