import mongoose, { Schema, Document } from "mongoose";

export interface ITrack {
  position: string;
  title: string;
  duration: string;
  artist?: string;
}

export interface ILabel {
  name: string;
  catno: string;
  /** Discogs label id, used to link back to the label's own website */
  discogsId?: number;
}

export interface IAlbum extends Document {
  discogsId?: number;
  /**
   * Discogs master of the release, shared by the pressings of one album. Unset when the release has none, or for
   * a record saved before this was stored: the Discogs check fills it in for records in the user's collection.
   */
  masterId?: number;
  isManual: boolean;
  /**
   * Owner of a manual album; unset for Discogs albums, which are meant to be shared by
   * every user who owns the release (per-user differences live in `CollectionItem.albumOverrides`
   * instead). A manual album is matched and edited by title+artist, so without an owner one
   * user's edit could silently change what another user, coincidentally matching the same
   * title and artist, sees.
   */
  user?: mongoose.Types.ObjectId;
  title: string;
  artist: string;
  year: string;
  thumb: string;
  cover_image: string;
  /** Broad Discogs genres (Jazz, Rock, ...); styles are the finer labels. */
  genres: string[];
  styles: string[];
  tracklist: ITrack[];
  labels: ILabel[];
}

export const trackSchema = new Schema<ITrack>({
  position: { type: String, default: '' },
  title: { type: String, default: '' },
  duration: { type: String, default: '' },
  artist: { type: String, default: '' },
}, { _id: false });

export const labelSchema = new Schema<ILabel>({
  name: { type: String, default: '' },
  catno: { type: String, default: '' },
  discogsId: { type: Number },
}, { _id: false });

const albumSchema = new Schema<IAlbum>({
  discogsId: {
    type: Number,
    unique: true,
    sparse: true, // Allows null/undefined values while maintaining uniqueness for non-null
    index: true,
  },
  masterId: {
    type: Number,
  },
  isManual: {
    type: Boolean,
    default: false,
  },
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    index: true,
  },
  title: {
    type: String,
    required: true,
  },
  artist: {
    type: String,
    required: true,
  },
  year: {
    type: String,
  },
  thumb: {
    type: String,
  },
  cover_image: {
    type: String,
  },
  genres: {
    type: [String],
    default: [],
  },
  styles: {
    type: [String],
    default: [],
  },
  tracklist: {
    type: [trackSchema],
    default: [],
  },
  labels: {
    type: [labelSchema],
    default: [],
  },
});

const Album = mongoose.model<IAlbum>("Album", albumSchema);
export default Album;
