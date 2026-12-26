import mongoose, { Schema, Document } from "mongoose";
import { ILabel, ITrack, labelSchema, trackSchema } from "./Album";

export interface IPriceCache {
  /** Price per condition grade from Discogs price_suggestions */
  mint?: number;
  nearMint?: number;
  veryGoodPlus?: number;
  veryGood?: number;
  goodPlus?: number;
  good?: number;
  fair?: number;
  poor?: number;
  currency: string;
  updatedAt?: Date;
}

export interface IFormatVerification {
  status: 'match' | 'mismatch' | 'unknown' | 'error';
  reasonCode?: string;
  detectedDiscogsFormat?: string;
  checkedAt?: Date;
  ignoredAt?: Date | null;
}

/**
 * State kept for the weekly Discogs check of a manually added album.
 * Absent on Discogs albums and on manual albums that have not been checked or dismissed yet.
 */
export interface IManualMatchCheck {
  /** Discogs release or master ids the user dismissed as wrong matches for this item. */
  ignoredDiscogsIds?: number[];
  /** True when the user asked to stop checking this manual album on Discogs. */
  disabled?: boolean;
  /** When the weekly manual-album check last queried Discogs for this item. */
  lastCheckedAt?: Date;
}

/**
 * Album data edited on this user's copy of a Discogs album. The Album document
 * is shared by every user who owns the release, so local edits live here and
 * are laid over it when the item is read. Only fields that differ from the
 * shared album are stored.
 */
export interface IAlbumOverrides {
  title?: string;
  artist?: string;
  year?: string;
  /** Broad Discogs genres (Jazz, Rock, ...). */
  genres?: string[];
  /** Finer Discogs styles (Modal, Hard Bop, ...). */
  styles?: string[];
  tracklist?: ITrack[];
  labels?: ILabel[];
  cover_image?: string;
  thumb?: string;
}

export interface ICollectionItem extends Document {
  user: mongoose.Types.ObjectId;
  album: mongoose.Types.ObjectId;
  format: {
    name: string;
    descriptions: string[];
    text: string;
  };
  mediaCondition?: string;
  sleeveCondition?: string;
  priceCache?: IPriceCache;
  /**
   * Value entered by hand for a manually added album, in USD like priceCache.
   * It is what getValueForItem returns, so manual items count in totals.
   */
  manualValue?: number | null;
  formatVerification?: IFormatVerification | null;
  customFields?: Map<string, string>;
  addedAt: Date;
  /** Local, per-user edits to the shared album. Empty/null when untouched. */
  albumOverrides?: IAlbumOverrides | null;
  /**
   * True while albumOverrides holds anything. Kept as a plain flag so it is
   * serialized everywhere, including the lean and aggregate read paths.
   */
  locallyModified?: boolean;
  /**
   * The Discogs collection entry (instance) this item was linked to. Discogs keeps it when it merges
   * releases, so a stored id shows which entry an item became. Set by the Discogs sync.
   */
  discogsInstanceId?: number;
  /** Tracking for weekly Discogs matching of manually added albums. */
  manualMatchCheck?: IManualMatchCheck;
}

const priceCacheSchema = new Schema<IPriceCache>({
  mint: { type: Number, default: null },
  nearMint: { type: Number, default: null },
  veryGoodPlus: { type: Number, default: null },
  veryGood: { type: Number, default: null },
  goodPlus: { type: Number, default: null },
  good: { type: Number, default: null },
  fair: { type: Number, default: null },
  poor: { type: Number, default: null },
  currency: { type: String, default: 'USD' },
  updatedAt: { type: Date, default: null },
}, { _id: false });

const formatVerificationSchema = new Schema<IFormatVerification>({
  status: {
    type: String,
    enum: ['match', 'mismatch', 'unknown', 'error'],
    required: true,
  },
  reasonCode: { type: String, default: null },
  detectedDiscogsFormat: { type: String, default: null },
  checkedAt: { type: Date, default: null },
  ignoredAt: { type: Date, default: null },
}, { _id: false });

const manualMatchCheckSchema = new Schema<IManualMatchCheck>({
  ignoredDiscogsIds: { type: [Number], default: undefined },
  disabled: { type: Boolean, default: undefined },
  lastCheckedAt: { type: Date, default: undefined },
}, { _id: false });

// `default: undefined` keeps unedited fields out of the document, so the stored
// overrides are exactly the fields the user changed.
const albumOverridesSchema = new Schema<IAlbumOverrides>({
  title: { type: String },
  artist: { type: String },
  year: { type: String },
  genres: { type: [String], default: undefined },
  styles: { type: [String], default: undefined },
  tracklist: { type: [trackSchema], default: undefined },
  labels: { type: [labelSchema], default: undefined },
  cover_image: { type: String },
  thumb: { type: String },
}, { _id: false });

const collectionItemSchema = new Schema<ICollectionItem>({
  user: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  album: {
    type: Schema.Types.ObjectId,
    ref: "Album",
    required: true,
  },
  format: {
    name: { type: String, required: true },
    descriptions: { type: [String], default: [] },
    text: { type: String, default: '' },
  },
  mediaCondition: {
    type: String,
    default: null,
  },
  sleeveCondition: {
    type: String,
    default: null,
  },
  priceCache: {
    type: priceCacheSchema,
    default: null,
  },
  manualValue: {
    type: Number,
    default: null,
  },
  formatVerification: {
    type: formatVerificationSchema,
    default: null,
  },
  customFields: {
    type: Map,
    of: String,
    default: () => new Map(),
  },
  addedAt: {
    type: Date,
    default: Date.now,
  },
  discogsInstanceId: {
    type: Number,
  },
  albumOverrides: {
    type: albumOverridesSchema,
    default: null,
  },
  locallyModified: {
    type: Boolean,
    default: false,
  },
  manualMatchCheck: {
    type: manualMatchCheckSchema,
    default: undefined,
  },
});

// Every read starts from a user and orders by date added: the community feed,
// the latest additions per public collection, a shared collection's listing.
collectionItemSchema.index({ user: 1, addedAt: -1 });
// Finds the item behind a Discogs collection entry; most items have no instance id.
collectionItemSchema.index({ user: 1, discogsInstanceId: 1 }, { sparse: true });

const CollectionItem = mongoose.model<ICollectionItem>(
  "CollectionItem",
  collectionItemSchema
);
export default CollectionItem;
