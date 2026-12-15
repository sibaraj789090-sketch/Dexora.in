export type SupportedPlatform = 'youtube' | 'instagram' | 'facebook';

export type Language = 'en' | 'hi';

export interface VideoFormat {
  format_id: string;
  kind: 'video' | 'audio';
  quality: string;
  height: number;
  ext: string;
  filesize: number | null;
  fps: number | null;
  has_audio: boolean;
  needs_merge: boolean;
  exceeds_limit: boolean;
}

export interface VideoInfo {
  platform: SupportedPlatform;
  url: string;
  title: string;
  uploader: string | null;
  duration: number | null;
  thumbnail: string | null;
  view_count: number | null;
  upload_date: string | null;
  max_size_mb: number;
  has_audio?: boolean;
  audio_notice?: string | null;
  formats: VideoFormat[];
}

export type DownloadJobStatus =
  | 'queued'
  | 'downloading'
  | 'merging'
  | 'ready'
  | 'error'
  | 'cancelled';

export interface DownloadJob {
  job_id: string;
  platform: SupportedPlatform;
  status: DownloadJobStatus;
  progress: number;
  downloaded_bytes: number;
  total_bytes: number | null;
  speed_bps: number | null;
  eta_seconds: number | null;
  filename: string | null;
  file_size: number | null;
  has_video?: boolean | null;
  has_audio?: boolean | null;
  video_codec?: string | null;
  audio_codec?: string | null;
  audio_profile?: string | null;
  audio_warning?: string | null;
  error_code: string | null;
  error_message: string | null;
}

export interface ClientValidationResult {
  valid: boolean;
  platform: SupportedPlatform | null;
  errorCode: string | null;
}
