import { contentAssistCaller } from "../content/assistModel";
import { AD_COPY_SCHEMA, type AdCopyCaller } from "./copy";

// Share the content assistant's model, credentials, timeout and error handling.
// A missing key returns null. draftAdCopy labels the template fallback.
export function adCopyCaller(): AdCopyCaller | null {
  return contentAssistCaller(AD_COPY_SCHEMA);
}
