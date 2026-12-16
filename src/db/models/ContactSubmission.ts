import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const CONTACT_RETENTION_DAYS = 365;
export const CONTACT_TTL_SECONDS = CONTACT_RETENTION_DAYS * 24 * 60 * 60;

const ContactSubmissionSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    ipHash: {
      type: String,
      required: false,
      maxlength: 64,
    },
  },
  {
    strict: true,
    timestamps: true,
    collection: "contact_submissions",
  }
);

ContactSubmissionSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: CONTACT_TTL_SECONDS, name: "contact_ttl_365d" }
);

export type ContactSubmissionDoc = InferSchemaType<typeof ContactSubmissionSchema>;

export const ContactSubmission: Model<ContactSubmissionDoc> =
  (mongoose.models.ContactSubmission as Model<ContactSubmissionDoc>) ||
  mongoose.model<ContactSubmissionDoc>("ContactSubmission", ContactSubmissionSchema);
