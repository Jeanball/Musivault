import mongoose, { Schema, Document } from 'mongoose';

/** Supported notification kinds; extend this union when adding new notification sources. */
export type NotificationType = 'manual_album_match';

export type NotificationStatus = 'unread' | 'dismissed';

/**
 * The Discogs release or master proposed for a manually added album.
 * Enough metadata is kept so the Notifications list and album banner render without calling Discogs.
 */
export interface IManualMatchCandidate {
  /** Whether the match points to a Discogs master or an orphan release with no master. */
  discogsType: 'master' | 'release';
  /** Discogs master id when `discogsType === 'master'`, or release id otherwise. */
  discogsId: number;
  /** Discogs master id when known (always set for masters, optional for releases). */
  masterId?: number;
  title: string;
  artist: string;
  year?: string;
  thumb?: string;
  formats?: string[];
  catno?: string;
  matchReason: 'catno' | 'artist_title';
}

/** Snapshot of a manual-album match notification. */
export interface IManualAlbumMatchPayload {
  albumTitle: string;
  albumArtist: string;
  albumFormat: string;
  candidate: IManualMatchCandidate;
}

export interface INotification extends Document {
  user: mongoose.Types.ObjectId;
  type: NotificationType;
  itemId: mongoose.Types.ObjectId;
  status: NotificationStatus;
  payload: IManualAlbumMatchPayload;
  createdAt: Date;
  updatedAt: Date;
}

const manualMatchCandidateSchema = new Schema<IManualMatchCandidate>({
  discogsType: { type: String, enum: ['master', 'release'], required: true },
  discogsId: { type: Number, required: true },
  masterId: { type: Number },
  title: { type: String, required: true },
  artist: { type: String, required: true },
  year: { type: String },
  thumb: { type: String },
  formats: { type: [String], default: undefined },
  catno: { type: String },
  matchReason: { type: String, enum: ['catno', 'artist_title'], required: true },
}, { _id: false });

const manualAlbumMatchPayloadSchema = new Schema<IManualAlbumMatchPayload>({
  albumTitle: { type: String, required: true },
  albumArtist: { type: String, required: true },
  albumFormat: { type: String, required: true },
  candidate: { type: manualMatchCandidateSchema, required: true },
}, { _id: false });

const notificationSchema = new Schema<INotification>({
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  type: {
    type: String,
    enum: ['manual_album_match'],
    required: true,
  },
  itemId: {
    type: Schema.Types.ObjectId,
    ref: 'CollectionItem',
    required: true,
  },
  status: {
    type: String,
    enum: ['unread', 'dismissed'],
    default: 'unread',
    required: true,
  },
  payload: {
    type: manualAlbumMatchPayloadSchema,
    required: true,
  },
}, {
  timestamps: true,
});

// Fast listing and unread badge count per user.
notificationSchema.index({ user: 1, status: 1, createdAt: -1 });
// Fast deduplication per item and cleanup on rematch or deletion.
notificationSchema.index({ user: 1, type: 1, itemId: 1 });

const Notification = mongoose.model<INotification>('Notification', notificationSchema);

export default Notification;
