import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const NewsletterSubscriberSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    status: {
      type: String,
      enum: ["pending", "subscribed", "unsubscribed"],
      default: "pending",
      required: true,
    },
    pendingAt: {
      type: Date,
      required: false,
    },
    subscribedAt: {
      type: Date,
      required: false,
    },
    unsubscribedAt: {
      type: Date,
      required: false,
    },
  },
  {
    strict: true,
    timestamps: true,
    collection: "newsletter_subscribers",
  }
);

export type NewsletterSubscriberDoc = InferSchemaType<typeof NewsletterSubscriberSchema>;

export const NewsletterSubscriber: Model<NewsletterSubscriberDoc> =
  (mongoose.models.NewsletterSubscriber as Model<NewsletterSubscriberDoc>) ||
  mongoose.model<NewsletterSubscriberDoc>("NewsletterSubscriber", NewsletterSubscriberSchema);
