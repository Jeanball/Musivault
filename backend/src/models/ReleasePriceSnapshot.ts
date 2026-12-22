import mongoose, { Document, Schema } from 'mongoose';

/**
 * Daily price snapshot for a Discogs release across every condition grade.
 *
 * Stored per `discogsId` rather than per collection item so users who own the
 * same pressing share one history, and changing an item's media condition keeps
 * past and present prices comparable on the same grade.
 */
export interface IReleasePriceSnapshot extends Document {
  discogsId: number;
  /** Local calendar day of the snapshot, 'YYYY-MM-DD'. */
  day: string;
  capturedAt: Date;
  /** USD by default, matching priceCache; currency conversion happens on render. */
  currency: string;
  mint?: number | null;
  nearMint?: number | null;
  veryGoodPlus?: number | null;
  veryGood?: number | null;
  goodPlus?: number | null;
  good?: number | null;
  fair?: number | null;
  poor?: number | null;
}

const releasePriceSnapshotSchema = new Schema<IReleasePriceSnapshot>({
  discogsId: {
    type: Number,
    required: true,
  },
  day: {
    type: String,
    required: true,
  },
  capturedAt: {
    type: Date,
    default: Date.now,
  },
  currency: {
    type: String,
    default: 'USD',
  },
  mint: { type: Number, default: null },
  nearMint: { type: Number, default: null },
  veryGoodPlus: { type: Number, default: null },
  veryGood: { type: Number, default: null },
  goodPlus: { type: Number, default: null },
  good: { type: Number, default: null },
  fair: { type: Number, default: null },
  poor: { type: Number, default: null },
});

// One snapshot per release per calendar day, and ordered scans by release.
releasePriceSnapshotSchema.index({ discogsId: 1, day: 1 }, { unique: true });

const ReleasePriceSnapshot = mongoose.model<IReleasePriceSnapshot>(
  'ReleasePriceSnapshot',
  releasePriceSnapshotSchema
);

export default ReleasePriceSnapshot;
