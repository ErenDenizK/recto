// The public surface of the signature core: saved signatures, and placing one on a page.
export { imageInk } from './image-ink';
export {
  type Box,
  type Handle,
  isPlacedSignature,
  moveSignature,
  naturalSignatureSize,
  placedSignatureRect,
  type PlacedSignature,
  placeSignature,
  resizeSignature,
  resizeSignatureBox,
  SIGNATURE_ID_PREFIX,
  SIGNATURE_INK,
  SIGNATURE_LINE,
  type SignatureAppearance,
  signatureAppearance,
  type SignaturePage,
  type SignaturePlacement,
  signatureId,
} from './placement';
export {
  createSavedSignatures,
  defaultSignature,
  getSavedSignatures,
  indexedDbSignatureBackend,
  memorySignatureBackend,
  type RemovedSignature,
  SAVED_SIGNATURE_LIMIT,
  SAVED_SIGNATURES_DB,
  type SavedSignatures,
  type SavedSignaturesState,
  type SavedSignaturesStatus,
  type SignatureBackend,
} from './saved-signatures';
export {
  drawnInk,
  NAME_MAX,
  PAD_HEIGHT,
  PAD_WIDTH,
  parseSavedSignature,
  parseSignatureInk,
  type SavedSignature,
  type SignatureInk,
  type StrokePoint,
  TYPED_MAX,
} from './signature-ink';
export { svgPath, traceSmooth, type PathSink } from './smooth-ink';
export {
  loadSignatureFace,
  TYPED_SIGNATURE_FONT,
  TYPED_SIGNATURE_SIZE,
  TYPED_SIGNATURE_WEIGHT,
  typedSignatureFont,
} from './typed-signature';
