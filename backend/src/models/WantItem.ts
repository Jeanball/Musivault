import mongoose, { Schema, Document } from 'mongoose';

/** What Discogs reported about the copies for sale of a release, at `checkedAt`. */
export interface IWantMarket {
    /** Number of copies for sale, anywhere. 0 when there are none. */
    forSale: number;
    /** The lowest asking price, without shipping, in `currency`. Absent when nothing is for sale. */
    lowest?: number;
    currency?: string;
    checkedAt: Date;
}

/**
 * A release the user wants. Mirrors an entry of the Discogs wantlist; the release data is copied onto the
 * want itself (not an `Album`), because a want is never a collection record and must not appear in
 * collection counts, stats or the public share.
 */
export interface IWantItem extends Document {
    user: mongoose.Types.ObjectId;
    /** Discogs release id. One want per user and release. */
    releaseId: number;
    /** Discogs master id, shared by the pressings of one album. Absent when the release has none. */
    masterId?: number;
    artist: string;
    title: string;
    year?: number;
    thumb?: string;
    cover?: string;
    /** Format name (Vinyl, CD, ...) and its descriptions (LP, Album, ...), joined for display. */
    format?: string;
    formatDescriptions: string[];
    label?: string;
    catno?: string;
    genres: string[];
    styles: string[];
    /** When the user added it on Discogs. */
    dateAdded: Date;
    /** `discogs` for a copy of a Discogs wantlist entry; `musivault` is reserved for wants kept only here. */
    origin: 'discogs' | 'musivault';
    /** The copies for sale as of the last price check; absent before the first one. */
    market?: IWantMarket;
    createdAt: Date;
    updatedAt: Date;
}

const wantItemSchema = new Schema<IWantItem>({
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    releaseId: { type: Number, required: true },
    masterId: { type: Number },
    artist: { type: String, default: '' },
    title: { type: String, required: true },
    year: { type: Number },
    thumb: { type: String },
    cover: { type: String },
    format: { type: String },
    formatDescriptions: { type: [String], default: [] },
    label: { type: String },
    catno: { type: String },
    genres: { type: [String], default: [] },
    styles: { type: [String], default: [] },
    dateAdded: { type: Date, required: true },
    origin: { type: String, enum: ['discogs', 'musivault'], default: 'discogs' },
    market: {
        type: new Schema<IWantMarket>({
            forSale: { type: Number, required: true },
            lowest: { type: Number },
            currency: { type: String },
            checkedAt: { type: Date, required: true }
        }, { _id: false }),
        default: undefined
    }
}, { timestamps: true });

wantItemSchema.index({ user: 1, releaseId: 1 }, { unique: true });

export default mongoose.model<IWantItem>('WantItem', wantItemSchema);
