import mongoose, { Schema, Document } from "mongoose"
import bcrypt from "bcryptjs"
import { v4 as uuidv4 } from 'uuid'

export interface IDiscoverLocation {
  lat: number
  lon: number
  /** Human-readable place name, shown so the user can tell where the results are centred. */
  label?: string
  source: 'browser' | 'ip' | 'manual'
}

export interface IUserPreferences {
  theme: string
  isPublic: boolean
  wideScreenMode: boolean
  language: string
  enableConditionGrading: boolean
  preferredCurrency: string
  /** Sorts "The Beatles" under B: a leading "the", "a" or "an" is skipped. */
  sortIgnoreLeadingArticle: boolean
  /** Visible columns in the collection table: base keys or `custom:<fieldId>`. */
  tableColumns: string[]
  /** Styles the user unchecked in Discover's upcoming releases. Empty = show all. */
  discoverExcludedStyles: string[]
  /** Styles the user follows on top of those in their collection (lowercase). Feeds the upcoming releases fetch. */
  discoverIncludedStyles: string[]
  /** Last position used by the "near you" sections, so we don't re-prompt on every visit. */
  discoverLocation?: IDiscoverLocation
  /** Search radius shared by every "near you" section — shops and concerts alike. */
  discoverRadiusKm: number
}

export interface IDiscogsConnection {
  enabled: boolean
  /** `server` uses the instance's `DISCOGS_PAT` (admins only, no token stored); `own` uses the user's token. */
  source: 'server' | 'own'
  username: string
  /** AES-256-GCM payload, see `crypto.utils.ts`. Never sent to the client. */
  tokenEncrypted?: string
  connectedAt: Date
  /** Set when Discogs rejects the stored token (revoked or regenerated). */
  needsReconnect: boolean
}

export interface IUser extends Document<mongoose.Types.ObjectId> {
  username: string
  email: string
  displayName?: string
  password?: string
  isAdmin: boolean
  preferences: IUserPreferences
  discogs?: IDiscogsConnection
  publicShareId: string
  createdAt: Date
  lastLogin?: Date
  authProvider: 'local' | 'oidc'
  authId?: string
  /** Bumped whenever the password changes, so a token signed before that point is rejected. */
  tokenVersion: number
  comparePassword(password: string): Promise<boolean>
}

const userSchema = new Schema<IUser>({
  username: {
    type: String,
    required: true,
    unique: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
  },
  displayName: {
    type: String,
    default: '',
  },
  password: {
    type: String,
    required: function (this: IUser) {
      return this.authProvider === 'local'
    },
  },
  isAdmin: {
    type: Boolean,
    default: false,
  },
  preferences: {
    theme: {
      type: String,
      default: 'dark'
    },
    isPublic: {
      type: Boolean,
      default: false
    },
    wideScreenMode: {
      type: Boolean,
      default: true
    },
    language: {
      type: String,
      default: 'en'
    },
    enableConditionGrading: {
      type: Boolean,
      default: false
    },
    preferredCurrency: {
      type: String,
      default: 'USD'
    },
    sortIgnoreLeadingArticle: {
      type: Boolean,
      default: false
    },
    tableColumns: {
      type: [String],
      default: []
    },
    discoverExcludedStyles: {
      type: [String],
      default: []
    },
    discoverIncludedStyles: {
      type: [String],
      default: []
    },
    discoverLocation: {
      type: new Schema<IDiscoverLocation>({
        lat: { type: Number, required: true },
        lon: { type: Number, required: true },
        label: { type: String },
        source: { type: String, enum: ['browser', 'ip', 'manual'], required: true }
      }, { _id: false }),
      default: undefined
    },
    discoverRadiusKm: {
      type: Number,
      default: 25
    }
  },
  discogs: {
    type: new Schema<IDiscogsConnection>({
      enabled: { type: Boolean, default: false },
      source: { type: String, enum: ['server', 'own'], required: true },
      username: { type: String, required: true },
      tokenEncrypted: { type: String, select: false },
      connectedAt: { type: Date, default: Date.now },
      needsReconnect: { type: Boolean, default: false }
    }, { _id: false }),
    default: undefined
  },
  publicShareId: {
    type: String,
    unique: true,
    sparse: true,
    default: () => uuidv4()
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  lastLogin: {
    type: Date,
    default: null
  },
  authProvider: {
    type: String,
    enum: ['local', 'oidc'],
    default: 'local'
  },
  authId: {
    type: String,
    sparse: true,
    unique: true
  },
  tokenVersion: {
    type: Number,
    default: 0
  }
})

/**
 * The token-invalidation rule applied in the pre-save hook below (A-6), kept as a pure
 * function so it can be tested without a database: a password change (including it being
 * cleared, e.g. on OIDC linking) invalidates every token already signed for this account.
 * Skipped on creation, where the token is generated from the in-memory document before
 * this first save runs.
 */
export function nextTokenVersion(isNew: boolean, passwordModified: boolean, currentVersion: number): number {
  return !isNew && passwordModified ? (currentVersion || 0) + 1 : currentVersion;
}

userSchema.pre<IUser>("save", async function (next) {
  this.tokenVersion = nextTokenVersion(this.isNew, this.isModified("password"), this.tokenVersion);

  // Skip password hashing for OIDC users or if password not modified
  if (!this.isModified("password") || !this.password) {
    return next()
  }

  try {
    const salt = await bcrypt.genSalt(10)
    this.password = await bcrypt.hash(this.password, salt)
    next()
  } catch (error) {
    if (error instanceof Error) {
      next(error);
    } else {
      next(new Error('An unknown error occurred during password hashing'));
    }
  }
})

userSchema.methods.comparePassword = function (candidatePassword: string): Promise<boolean> {
  if (!this.password) {
    return Promise.resolve(false)
  }
  return bcrypt.compare(candidatePassword, this.password)
}


const User = mongoose.model<IUser>("User", userSchema)

export default User