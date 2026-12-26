/** Candidate Discogs master or orphan release proposed for a manual album. */
export interface ManualMatchCandidate {
  discogsType: 'master' | 'release';
  discogsId: number;
  masterId?: number;
  title: string;
  artist: string;
  year?: string;
  thumb?: string;
  formats?: string[];
  catno?: string;
  matchReason: 'catno' | 'artist_title';
}

/** Payload attached to a `manual_album_match` notification. */
export interface ManualAlbumMatchPayload {
  albumTitle: string;
  albumArtist: string;
  albumFormat: string;
  candidate: ManualMatchCandidate;
}

/** A user notification returned by `/api/notifications`. */
export interface UserNotification {
  _id: string;
  type: 'manual_album_match';
  itemId: string;
  status: 'unread' | 'dismissed';
  payload: ManualAlbumMatchPayload;
  createdAt: string;
  updatedAt: string;
}
