// The public surface of @pdf-editor/app-core/article: a document's pages as text in reading order.
export { type Article, type ArticleEngine, createArticle, type ReadOptions } from './article';
export { joinPages } from './page';
export type {
  ArticlePage,
  ArticlePiece,
  HeadingPiece,
  ItemPiece,
  PageBox,
  ParagraphPiece,
  PicturePiece,
  TextRun,
} from './types';
