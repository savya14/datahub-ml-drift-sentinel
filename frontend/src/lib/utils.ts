import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function parseDatasetName(urn: string): string {
  if (!urn || typeof urn !== 'string') return '';
  
  // Format: urn:li:dataset:(urn:li:dataPlatform:custom,churn_features,PROD)
  // Or: urn:li:dataset:(urn:li:dataPlatform:custom, signup_channel, PROD)
  const match = urn.match(/,([^,]+),/);
  if (match && match[1]) {
    return match[1].trim();
  }
  
  // Fallback if not using the exact 3-part tuple
  const parts = urn.split(':');
  const lastPart = parts.pop() || '';
  if (lastPart) {
    const commaParts = lastPart.split(',');
    return commaParts.length > 1 ? commaParts[1].trim() : lastPart.trim();
  }
  
  return urn.trim();
}
