'use client';
import EditableText,{TextEditingContext} from './EditableText';
import {portalVideoAsset} from '@/lib/portal-video';
import { portalImageProps, portalImageSource } from '@/lib/portal-images';
import React, { useEffect, useRef, useState, useContext } from 'react';
import {attendanceDraftIdentity,usePortalAttendanceDraft} from '@/components/portal/PortalAttendanceDraft';
import type {
  AnnouncementElement,
  AttendanceFormPreviewState,
  AttendanceGateElement,
  PortalParams,
  VideoGateElement,
} from '@/types';
import type { FormFieldDefinition } from '@/types/attendance';
import {
  computeVideoFrameDimensions,
  resolveAttendanceFormFields,
  resolveGateAppearanceStyle,
  resolveGateTextStyle,
  type GateScreenId,
  type RenderMode,
} from '@/lib/template-document';
import { getDialogMaxWidth, getDialogThemeStyles } from './PortalRenderer';
import { DUPLICATE_ATTENDEE_PHONE_FIELD_ID, findPhoneField, requireDuplicateAttendeePhoneField } from '@/lib/attendance/identity';
import {
  gateAction,
  GateActionError,
  startGateVideo,
  MOCK_ATTENDANCE_SESSION,
  type AttendanceContext,
  type SimulationOutcome,
} from './flow-runtime';

type GateElement = VideoGateElement | AttendanceGateElement | AnnouncementElement;

export default function FlowGate({
  element,
  screen,
  mode,
  params,
  portalSessionId,
  attendanceContext,
  attendancePreviewState = 'normal',
  isDesktop,
  outcome,
  onDone,
  onResult,
  autoHeight = false,
}: {
  element: GateElement;
  screen: GateScreenId;
  mode: RenderMode;
  params: Partial<PortalParams>;
  portalSessionId?: string;
  attendanceContext?: AttendanceContext;
  attendancePreviewState?: AttendanceFormPreviewState;
  isDesktop: boolean;
  autoHeight?: boolean;
  outcome: SimulationOutcome;
  onDone: (reason?: 'guest') => void;
  onResult: (message: string) => void;
}) {
  const textEditor=useContext(TextEditingContext);
  const wait = element.type === 'attendance_gate' ? 0 : Math.max(0, element.skipAfter ?? 5);
  const [seconds, setSeconds] = useState(wait);
  useEffect(() => {
    setSeconds(wait);
  }, [wait]);

  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [duplicatePhoneFieldId, setDuplicatePhoneFieldId] = useState<string | null>(null);
  const attendanceDraft=usePortalAttendanceDraft();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [videoServerReady,setVideoServerReady]=useState(mode!=='live'||screen!=='video_gate');
  const videoDeadline=useRef<number|null>(null);
  useEffect(()=>{
    if(mode!=='live'||screen!=='video_gate'){setVideoServerReady(true);return;}
    let active=true;let retry:ReturnType<typeof setTimeout>|undefined;
    setVideoServerReady(false);videoDeadline.current=null;
    async function start(){try{
      const remainingMs=await startGateVideo(mode,params,portalSessionId);
      if(!active)return;
      videoDeadline.current=Date.now()+remainingMs;
      setSeconds(Math.ceil(remainingMs/1000));setVideoServerReady(true);setError('');
    }catch(cause){if(active){setError(cause instanceof Error?cause.message:'Không thể xác minh quảng cáo.');retry=setTimeout(()=>void start(),2000);}}}
    void start();
    return()=>{active=false;if(retry)clearTimeout(retry);};
  },[mode,screen,portalSessionId,params.mac,wait]);
  const [muted,setMuted]=useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoWaiting, setVideoWaiting] = useState(true);
  const [videoMeta, setVideoMeta] = useState<{ url: string; width: number; height: number } | null>(null);
  const [frameEnv, setFrameEnv] = useState<{ width: number; viewportHeight: number }>(() => ({
    width: isDesktop ? 664 : 330,
    viewportHeight: isDesktop ? 900 : 844,
  }));

  const currentVideoUrl = element.type === 'video_gate' ? element.videoUrl || '' : '';

  useEffect(() => {
    if (!currentVideoUrl) {
      setVideoMeta(null);
      return;
    }
    setVideoMeta((prev) => (prev && prev.url === currentVideoUrl ? prev : null));
  }, [currentVideoUrl]);

  useEffect(() => {
    const el = contentRef.current;
    const update = () => {
      const measuredW = el?.clientWidth || (isDesktop ? 664 : 330);
      const measuredH =
        typeof window !== 'undefined' && window.innerHeight > 0
          ? window.innerHeight
          : isDesktop
          ? 900
          : 844;
      setFrameEnv((prev) =>
        prev.width === measuredW && prev.viewportHeight === measuredH
          ? prev
          : { width: measuredW, viewportHeight: measuredH }
      );
    };
    update();
    const observer =
      typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(update) : null;
    if (observer && el) observer.observe(el);
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', update);
      window.addEventListener('orientationchange', update);
    }
    return () => {
      observer?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', update);
        window.removeEventListener('orientationchange', update);
      }
    };
  }, [isDesktop]);

  useEffect(() => {
    const video = videoRef.current;
    if (mode === 'edit' || element.type !== 'video_gate' || !element.videoUrl || !video) return;
    video.muted=false;video.volume=1;
    void video.play().then(()=>setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
  }, [mode, element.type, currentVideoUrl]);

  function playVideoWithSound() {
    const video = videoRef.current;
    if (!video || mode === 'edit') return;
    // These DOM operations must run synchronously inside the tap, before React effects.
    video.muted = false;
    video.volume = 1;
    setMuted(false);
    setPlaybackBlocked(false);
    setError('');
    void video.play().catch(() => {
      setPlaybackBlocked(true);
      setError('Chưa phát được video. Hãy chạm Phát video để thử lại.');
    });
  }

  const session =
    attendanceContext?.session || (mode !== 'live' ? MOCK_ATTENDANCE_SESSION : undefined);
  const draftIdentity=mode==='live'&&screen==='attendance_gate'&&session&&params.mac?attendanceDraftIdentity(session.id,params.mac):null;
  const theme = getDialogThemeStyles(element.dialogTheme);
  const rawFields: FormFieldDefinition[] = session?.formSchema?.length
    ? session.formSchema
    : MOCK_ATTENDANCE_SESSION.formSchema;
  const configuredFields: FormFieldDefinition[] =
    element.type === 'attendance_gate'
      ? resolveAttendanceFormFields(rawFields, element, session)
      : rawFields;
  const fields: FormFieldDefinition[] = duplicatePhoneFieldId
    ? requireDuplicateAttendeePhoneField(configuredFields)
    : configuredFields;
  // The challenge field is temporary. Keeping the published schema key stable
  // preserves the visitor's already-entered name and department when it appears.
  const draftSchemaKey=JSON.stringify(configuredFields.map(field=>[field.id,field.defaultValue]));

  useEffect(() => {
    setDuplicatePhoneFieldId(null);
  }, [session?.id]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (mode === 'edit' || element.type !== 'attendance_gate') return;
    const startMs = session?.startTime ? Date.parse(session.startTime) : NaN;
    if (!Number.isFinite(startMs) || startMs <= Date.now()) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mode, element.type, session?.startTime]);

  const sessionStartMs = session?.startTime ? Date.parse(session.startTime) : NaN;
  const livePreStartSeconds =
    element.type === 'attendance_gate' &&
    Number.isFinite(sessionStartMs) &&
    sessionStartMs > nowMs
      ? Math.max(0, Math.ceil((sessionStartMs - nowMs) / 1000))
      : 0;

  const isPreviewEarlyCheckin =
    mode !== 'live' &&
    element.type === 'attendance_gate' &&
    attendancePreviewState === 'early_checkin';
  const preStartRemainingSeconds =
    livePreStartSeconds > 0 ? livePreStartSeconds : isPreviewEarlyCheckin ? 900 : 0;
  const effectiveSessionStartMs =
    livePreStartSeconds > 0 && Number.isFinite(sessionStartMs)
      ? sessionStartMs
      : nowMs + 900 * 1000;

  const formatPreStartCountdown = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  useEffect(() => {
    const defaults=Object.fromEntries(
        fields
          .filter((field) => field.defaultValue !== undefined)
          .map((field) => [field.id, field.defaultValue])
      );
    setAnswers(draftIdentity&&attendanceDraft?attendanceDraft.read(draftIdentity,defaults,fields.map(field=>field.id)):defaults);
  }, [session?.id,draftIdentity,draftSchemaKey,attendanceDraft]);

  useEffect(() => {
    if (mode === 'edit' || seconds <= 0 || !videoServerReady) return;
    const timer = setTimeout(() => setSeconds(n => videoDeadline.current!==null ? Math.max(0,Math.ceil((videoDeadline.current-Date.now())/1000)) : n-1), 1000);
    return () => clearTimeout(timer);
  }, [mode, seconds, videoServerReady]);

  async function complete(event?: React.FormEvent) {
    event?.preventDefault();
    if (mode === 'edit' || seconds > 0 || !videoServerReady || pending) return;
    setError('');
    if (screen === 'attendance_gate') {
      const missing = fields.find(
        (f) =>
          f.required &&
          (answers[f.id] === undefined ||
            answers[f.id] === false ||
            String(answers[f.id]).trim() === '' ||
            (Array.isArray(answers[f.id]) && (answers[f.id] as unknown[]).length === 0))
      );
      if (missing) {
        setError(`Vui lòng điền ${missing.label}`);
        return;
      }
    }
    if (mode === 'simulate' && outcome !== 'success') {
      const message =
        outcome === 'error'
          ? 'Không thể hoàn tất. Hãy thử lại (mô phỏng).'
          : 'Đang chờ xử lý (mô phỏng)…';
      setError(message);
      onResult(message);
      return;
    }
    setPending(true);
    try {
      await gateAction({ screen, mode, params, portalSessionId, session, answers });
      if(draftIdentity)attendanceDraft?.clear(draftIdentity);
      onDone();
    } catch (cause) {
      if (cause instanceof GateActionError && cause.code === 'DUPLICATE_ATTENDEE_PHONE_REQUIRED') {
        const phoneField = findPhoneField(configuredFields);
        setDuplicatePhoneFieldId(phoneField?.id || DUPLICATE_ATTENDEE_PHONE_FIELD_ID);
        setError(cause.message);
        return;
      }
      setError(
        cause instanceof Error ? cause.message : 'Lỗi kết nối máy chủ. Vui lòng thử lại.'
      );
    } finally {
      setPending(false);
    }
  }

  async function continueAsGuest() {
    if (mode === 'edit' || pending) return;
    setError('');
    setPending(true);
    try {
      await gateAction({
        screen,
        mode,
        params,
        portalSessionId,
        session,
        skipAttendance: true,
      });
      if(draftIdentity)attendanceDraft?.clear(draftIdentity);
      onDone('guest');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Không thể tiếp tục. Vui lòng thử lại.'
      );
    } finally {
      setPending(false);
    }
  }

  const isCustomizableGate =
    element.type === 'video_gate' || element.type === 'attendance_gate';
  const gateAppearance = isCustomizableGate
    ? resolveGateAppearanceStyle(element, isDesktop)
    : null;

  const titleTypo = isCustomizableGate
    ? resolveGateTextStyle(element.type, 'title', element)
    : undefined;
  const descriptionTypo = isCustomizableGate
    ? resolveGateTextStyle(element.type, 'description', element)
    : undefined;
  const primaryButtonTypo = isCustomizableGate
    ? resolveGateTextStyle(element.type, 'primaryButton', element)
    : undefined;
  const statusTypo = isCustomizableGate
    ? resolveGateTextStyle(element.type, 'status', element)
    : undefined;
  const errorTypo = isCustomizableGate
    ? resolveGateTextStyle(element.type, 'error', element)
    : undefined;
  const audioButtonTypo =
    element.type === 'video_gate'
      ? resolveGateTextStyle('video_gate', 'audioButton', element)
      : undefined;
  const progressTypo =
    element.type === 'video_gate'
      ? resolveGateTextStyle('video_gate', 'progress', element)
      : undefined;
  const fieldLabelTypo =
    element.type === 'attendance_gate'
      ? resolveGateTextStyle('attendance_gate', 'fieldLabel', element)
      : undefined;
  const fieldInputTypo =
    element.type === 'attendance_gate'
      ? resolveGateTextStyle('attendance_gate', 'fieldInput', element)
      : undefined;
  const placeholderTypo =
    element.type === 'attendance_gate'
      ? resolveGateTextStyle('attendance_gate', 'placeholder', element)
      : undefined;
  const guestButtonTypo =
    element.type === 'attendance_gate'
      ? resolveGateTextStyle('attendance_gate', 'guestButton', element)
      : undefined;

  const effectivePending =
    pending ||
    (mode !== 'live' &&
      element.type === 'attendance_gate' &&
      attendancePreviewState === 'submitting');

  const previewError =
    mode !== 'live' && element.type === 'attendance_gate'
      ? attendancePreviewState === 'missing_required'
        ? `Vui lòng điền ${(fields.find((f) => f.required) || fields[0])?.label || 'Họ và tên'}`
        : attendancePreviewState === 'error'
        ? 'Lỗi kết nối máy chủ. Vui lòng thử lại.'
        : ''
      : '';
  const effectiveError = error || previewError;

  const effectiveVideoMeta =
    videoMeta && videoMeta.url === currentVideoUrl ? videoMeta : null;
  const videoFrameMetrics =
    element.type === 'video_gate'
      ? computeVideoFrameDimensions({
          aspectRatio: element.aspectRatio || 'auto',
          videoWidth: effectiveVideoMeta?.width,
          videoHeight: effectiveVideoMeta?.height,
          objectFit: element.objectFit,
          objectPosition: element.objectPosition,
          frameWidth: element.frameWidth,
          frameWidthDesktop: element.frameWidthDesktop,
          maxVideoHeight: element.maxVideoHeight,
          isDesktop,
          containerWidth: frameEnv.width,
          viewportHeight: frameEnv.viewportHeight,
        })
      : null;

  function input(field: FormFieldDefinition) {
    const value = answers[field.id] ?? field.defaultValue ?? '';
    const update = (val: unknown) => {
      const next={...answers,[field.id]:val};
      if(draftIdentity)attendanceDraft?.save(draftIdentity,next);
      setAnswers(next);
    };
    const inputStyle: React.CSSProperties & Record<string, string | number | undefined> = {
      boxSizing: 'border-box',
      width: '100%',
      minHeight: 48,
      padding: 12,
      borderRadius: 8,
      backgroundColor: gateAppearance?.inputBgColor || '#ffffff',
      border: `1px solid ${gateAppearance?.inputBorderColor || '#cbd5e1'}`,
      ...(fieldInputTypo || {
        fontFamily: 'inherit',
        fontSize: '16px',
        color: '#0f172a',
      }),
      '--gate-input-focus-color': gateAppearance?.inputFocusColor || '#2563eb',
      '--gate-placeholder-color': String(placeholderTypo?.color || '#64748b'),
      '--gate-placeholder-font-family': String(
        placeholderTypo?.fontFamily || fieldInputTypo?.fontFamily || 'inherit'
      ),
      '--gate-placeholder-font-size': String(placeholderTypo?.fontSize || '16px'),
      '--gate-placeholder-font-weight': String(placeholderTypo?.fontWeight || 400),
      '--gate-placeholder-font-style': String(placeholderTypo?.fontStyle || 'normal'),
      '--gate-placeholder-text-decoration': String(
        placeholderTypo?.textDecoration || 'none'
      ),
      '--gate-placeholder-letter-spacing': String(
        placeholderTypo?.letterSpacing || '0px'
      ),
    };
    const common = {
      id: `gate-${field.id}`,
      name: field.id,
      required: field.required,
      disabled: mode === 'edit',
      'data-gate-text-group': 'fieldInput',
      style: inputStyle,
      'aria-label': field.label,
    };
    if(mode==='edit'&&textEditor&&!['select','radio','checkbox'].includes(field.type))return <div data-gate-text-group="fieldInput" style={{...inputStyle,...placeholderTypo}}><EditableText id={element.id} field={field.id===(session?.nameFieldKey||'fullname')?'namePlaceholder':field.id==='department'?'departmentPlaceholder':'placeholder:'+field.id} text={field.placeholder||'Nhập thông tin'} formatting={element.textFormatting}/></div>;
    if (field.type === 'select')
      return (
        <select {...common} value={String(value)} onChange={(e) => update(e.target.value)}>
          <option value="">Chọn…</option>
          {field.options?.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      );
    if (field.type === 'textarea')
      return (
        <textarea
          {...common}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          value={String(value)}
          onChange={(e) => update(e.target.value)}
        />
      );
    if (field.type === 'checkbox' && !field.options?.length)
      return (
        <input
          {...common}
          type="checkbox"
          style={{ width: 20, height: 20 }}
          checked={!!value}
          onChange={(e) => update(e.target.checked)}
        />
      );
    if (field.type === 'radio' || field.type === 'checkbox')
      return (
        <div>
          {field.options?.map((option) => (
            <label key={option} style={{ display: 'block', padding: 4 }}>
              <input
                type={field.type}
                name={field.id}
                disabled={mode === 'edit'}
                checked={
                  field.type === 'radio'
                    ? value === option
                    : Array.isArray(value) && value.includes(option)
                }
                onChange={(e) =>
                  update(
                    field.type === 'radio'
                      ? option
                      : e.target.checked
                      ? [...(Array.isArray(value) ? value : []), option]
                      : (Array.isArray(value) ? value : []).filter((item) => item !== option)
                  )
                }
              />{' '}
              {option}
            </label>
          ))}
        </div>
      );
    return (
      <input
        {...common}
        type={field.type === 'phone' ? 'tel' : field.type}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
        value={String(value)}
        onChange={(e) => update(e.target.value)}
      />
    );
  }

  const buttonStyle: React.CSSProperties = {
    minHeight: 48,
    padding: '12px 18px',
    width: '100%',
    background: gateAppearance?.primaryButtonBg || element.buttonBgColor || '#23556a',
    border: 0,
    borderRadius: 10,
    cursor:
      mode === 'edit' || seconds > 0 || !videoServerReady || effectivePending
        ? 'default'
        : 'pointer',
    opacity:
      mode === 'edit' || seconds > 0 || !videoServerReady || effectivePending ? 0.65 : 1,
    ...(primaryButtonTypo || {
      fontSize: 15,
      fontFamily: 'inherit',
      fontWeight: 600,
      lineHeight: 1.5,
      color: element.buttonTextColor || '#fff',
    }),
  };

  const resolvedTitleText =
    element.type === 'announcement'
      ? element.title
      : element.type === 'attendance_gate'
      ? element.dialogTitle || session?.dialogTitle || 'Điểm danh cuộc họp'
      : element.dialogTitle || 'Xem video để kết nối WiFi';

  const resolvedDescriptionText =
    element.type === 'announcement'
      ? element.message
      : element.type === 'attendance_gate'
      ? element.dialogMessage ||
        session?.dialogDescription ||
        'Vui lòng nhập thông tin để hoàn tất điểm danh và kết nối WiFi.'
      : element.dialogMessage ||
        'Vui lòng xem hết video ngắn để nhận quyền truy cập WiFi tốc độ cao.';

  const resolvedPrimaryButtonText = effectivePending
    ? 'Đang xử lý…'
    : mode !== 'edit' && seconds > 0
    ? `Đợi ${seconds}s để tiếp tục`
    : element.type === 'announcement'
    ? element.buttonText
    : element.type === 'attendance_gate'
    ? element.buttonText || session?.confirmButtonText || 'Xác nhận điểm danh & Kết nối'
    : element.buttonText || 'Tiếp tục kết nối WiFi';

  const contentGap = gateAppearance?.contentGap ?? 14;
  const backdropBlurCss = gateAppearance?.backdropBlurCss;
  const backdropBlurMatch = backdropBlurCss?.match(/blur\((\d+(?:\.\d+)?)px\)/);
  const backdropBlurPx = backdropBlurMatch ? Number(backdropBlurMatch[1]) : 0;

  return (
    <div
      className="portal-flow"
      data-flow-content={screen}
      data-attendance-preview-state={
        element.type === 'attendance_gate' ? attendancePreviewState : undefined
      }
      style={{
        fontFamily: "'Be Vietnam Pro', sans-serif",
        lineHeight: 1.65,
        width: '100%',
        height: autoHeight ? 'auto' : '100%',
        overflow: autoHeight ? 'visible' : 'auto',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'start',
      }}
    >
      <style>{`
        .portal-flow [data-gate-text-group="fieldInput"]::placeholder {
          color: var(--gate-placeholder-color, #64748b);
          font-family: var(--gate-placeholder-font-family, inherit);
          font-size: var(--gate-placeholder-font-size, 16px);
          font-weight: var(--gate-placeholder-font-weight, 400);
          font-style: var(--gate-placeholder-font-style, normal);
          text-decoration: var(--gate-placeholder-text-decoration, none);
          letter-spacing: var(--gate-placeholder-letter-spacing, 0px);
        }
        .portal-flow [data-gate-text-group="fieldInput"]:focus {
          border-color: var(--gate-input-focus-color, #2563eb) !important;
          outline: none;
        }
      `}</style>
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: getDialogMaxWidth(
            element.dialogSize,
            element.dialogMaxWidthDesktop,
            element.dialogMaxWidth,
            isDesktop
          ),
          background: gateAppearance
            ? gateAppearance.cardBackground
            : element.type === 'announcement'
            ? element.bgColor
            : theme.cardBg,
          border: gateAppearance ? gateAppearance.cardBorder : theme.cardBorder,
          borderRadius: gateAppearance
            ? gateAppearance.borderRadius
            : element.borderRadius || '20px',
          padding: gateAppearance ? gateAppearance.cardPadding : isDesktop ? 28 : 18,
          boxShadow: gateAppearance ? gateAppearance.cardBoxShadow : undefined,
          boxSizing: 'border-box',
          overflow: 'hidden',
          color: theme.messageColor,
        }}
      >
        {backdropBlurCss && (
          <div
            data-gate-backdrop-blur={backdropBlurPx || backdropBlurCss}
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 0,
              pointerEvents: 'none',
              backdropFilter: backdropBlurCss,
              WebkitBackdropFilter: backdropBlurCss,
            }}
          />
        )}
        <div
          ref={contentRef}
          data-gate-card-content="true"
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: `${contentGap}px`,
          }}
        >
          <h2
            data-gate-text-group="title"
            style={
              titleTypo
                ? { margin: 0, ...titleTypo }
                : {
                    margin: 0,
                    color:
                      element.type === 'announcement'
                        ? element.titleColor || theme.titleColor
                        : theme.titleColor,
                    lineHeight: 1.4,
                    fontSize:
                      element.type === 'announcement'
                        ? element.titleFontSize || '23px'
                        : '23px',
                    fontWeight:
                      element.type === 'announcement'
                        ? element.titleBold
                          ? 700
                          : 600
                        : 700,
                    fontStyle:
                      element.type === 'announcement' && element.titleItalic
                        ? 'italic'
                        : undefined,
                    overflowWrap: 'break-word',
                  }
            }
          >
            <EditableText id={element.id} field={element.type==='announcement'?'title':'dialogTitle'} text={resolvedTitleText} formatting={element.textFormatting}/>
          </h2>
          <p
            data-gate-text-group="description"
            style={
              descriptionTypo
                ? { margin: 0, ...descriptionTypo }
                : {
                    margin: 0,
                    color:
                      element.type === 'announcement' ? element.messageColor : undefined,
                    fontSize:
                      element.type === 'announcement'
                        ? element.messageFontSize || '15px'
                        : '15px',
                    fontWeight:
                      element.type === 'announcement' && element.messageBold
                        ? 700
                        : undefined,
                    fontStyle:
                      element.type === 'announcement' && element.messageItalic
                        ? 'italic'
                        : undefined,
                    overflowWrap: 'break-word',
                  }
            }
          >
            <EditableText id={element.id} field={element.type==='announcement'?'message':'dialogMessage'} text={resolvedDescriptionText} formatting={element.textFormatting}/>
          </p>
          {preStartRemainingSeconds > 0 && (
            <div
              role="status"
              data-gate-text-group="status"
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: theme.isDark ? 'rgba(245,158,11,0.16)' : '#fffbeb',
                border: theme.isDark
                  ? '1px solid rgba(245,158,11,0.4)'
                  : '1px solid #fde68a',
                ...(statusTypo || {
                  color: theme.isDark ? '#fde68a' : '#92400e',
                  fontSize: 13,
                  lineHeight: 1.5,
                }),
              }}
            >
              <strong>Điểm danh sớm trước giờ họp:</strong> Bạn có thể điền tên điểm danh
              ngay bây giờ. Hệ thống sẽ đếm ngược{' '}
              <strong>{formatPreStartCountdown(preStartRemainingSeconds)}</strong> và chính
              thức tính giờ từ{' '}
              <strong>
                {new Date(effectiveSessionStartMs).toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </strong>{' '}
              mà không cần điểm danh lại.
            </div>
          )}
          {element.type === 'video_gate' && videoFrameMetrics && (
            <>
              <div
                data-video-frame="true"
                data-video-aspect-ratio={videoFrameMetrics.aspectRatioCss}
                data-video-frame-width={videoFrameMetrics.widthPx}
                data-video-frame-height={videoFrameMetrics.heightPx}
                style={{...videoFrameMetrics.containerStyle,position:'relative'}}
              >
                {mode!=='edit'&&playbackBlocked&&<button type="button" aria-label="Phát video có âm thanh" onClick={playVideoWithSound} style={{position:'absolute',inset:0,zIndex:2,display:'grid',placeContent:'center',gap:12,border:0,background:'#0f172a80',color:'#fff',fontSize:15,cursor:'pointer'}}><span style={{fontSize:40}}>▶</span><span>Chạm vào video để phát</span></button>}
                {element.videoUrl ? (
                  <video
                    ref={videoRef}
                    src={portalVideoAsset(element.videoUrl).src}
                    poster={
                      element.poster ? portalImageSource(element.poster, isDesktop, mode !== 'live') : portalVideoAsset(element.videoUrl).poster || undefined
                    }
                    autoPlay={mode !== 'edit'}
                    muted={muted}
                    playsInline
                    controls={mode !== 'edit'}
                    preload="metadata"
                    onLoadedMetadata={(event) => {
                      const v = event.currentTarget;
                      if (!currentVideoUrl || v.videoWidth <= 0 || v.videoHeight <= 0)
                        return;
                      setVideoMeta({
                        url: currentVideoUrl,
                        width: v.videoWidth,
                        height: v.videoHeight,
                      });
                    }}
                    onPlaying={() => {
                      setPlaybackBlocked(false);
                      setVideoWaiting(false);
                    }}
                    onWaiting={() => setVideoWaiting(true)}
                    onTimeUpdate={(event) => {
                      const v = event.currentTarget;
                      if (Number.isFinite(v.duration) && v.duration > 0)
                        setVideoProgress(
                          Math.min(100, Math.floor((v.currentTime / v.duration) * 100))
                        );
                    }}
                    onClick={()=>{if(muted||playbackBlocked)playVideoWithSound();}}
                    onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
                    onError={() => {
                      setVideoWaiting(false);
                      setPlaybackBlocked(true);
                      setVideoMeta(null);
                      setError(
                        'Không tải được video. Hãy kiểm tra kết nối WiFi rồi thử phát lại.'
                      );
                    }}
                    style={videoFrameMetrics.videoStyle}
                  />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 20,
                      boxSizing: 'border-box',
                      color: '#fff',
                    }}
                  >
                    Chưa có video
                  </div>
                )}
              </div>
              {element.videoUrl && (
                <div>
                  <div
                    data-gate-text-group="progress"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      marginBottom: 6,
                      ...(progressTypo || { fontSize: 12, opacity: 0.8 }),
                    }}
                  >
                    <span>
                      {mode !== 'edit' && videoWaiting
                        ? 'Đang tải video…'
                        : 'Tiến trình xem video'}
                    </span>
                    <span>{videoProgress}%</span>
                  </div>
                  <progress
                    aria-label="Tiến trình xem video"
                    value={videoProgress}
                    max={100}
                    style={{
                      width: '100%',
                      height: 5,
                      accentColor: element.buttonBgColor || '#b91c1c',
                    }}
                  />
                </div>
              )}
            </>
          )}
          {element.type === 'announcement' && (
            <>
              {element.imageUrl && (
                <img
                  {...portalImageProps(element.imageUrl, isDesktop, false, mode !== 'live')}
                  alt={element.title}
                  style={{
                    width: '100%',
                    maxHeight: 300,
                    objectFit: 'contain',
                  }}
                />
              )}
              {element.videoUrl && (
                <video
                  src={portalVideoAsset(element.videoUrl).src}
                  autoPlay={mode !== 'edit' && element.autoPlayVideo !== false}
                  muted
                  playsInline
                  controls={mode !== 'edit'}
                  style={{ width: '100%', maxHeight: 300, objectFit: 'contain' }}
                />
              )}
            </>
          )}
          {effectiveError && (
            <p
              role="alert"
              data-gate-text-group="error"
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 8,
                background: '#fff1f2',
                ...(errorTypo || { color: '#9f1239', fontSize: 13 }),
              }}
            >
              {effectiveError}
            </p>
          )}
          {element.type === 'attendance_gate' ? (
            <form
              onSubmit={complete}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: `${contentGap}px`,
              }}
            >
              {fields.map((field) => (
                <div key={field.id} style={{ textAlign: 'left' }}>
                  <label
                    htmlFor={`gate-${field.id}`}
                    data-gate-text-group="fieldLabel"
                    style={{
                      display: 'block',
                      marginBottom: 5,
                      ...(fieldLabelTypo || { fontSize: 14, fontWeight: 500 }),
                    }}
                  >
                    <EditableText id={element.id} field={field.id===(session?.nameFieldKey||'fullname')?'nameLabel':field.id==='department'?'departmentLabel':'fieldLabel:'+field.id} text={field.label} formatting={element.textFormatting}/>
                    {field.required ? ' *' : ''}
                  </label>
                  {input(field)}
                </div>
              ))}
              <button
                type="submit"
                data-gate-text-group="primaryButton"
                disabled={mode !== 'edit' && effectivePending}
                style={buttonStyle}
              >
                <EditableText id={element.id} field="buttonText" text={resolvedPrimaryButtonText||''} formatting={element.textFormatting}/>
              </button>
              <button
                type="button"
                data-gate-text-group="guestButton"
                disabled={mode !== 'edit' && effectivePending}
                onClick={() => void continueAsGuest()}
                style={{
                  minHeight: 48,
                  padding: '12px 18px',
                  width: '100%',
                  background: 'transparent',
                  border: '1px solid currentColor',
                  borderRadius: 10,
                  cursor: mode === 'edit' || effectivePending ? 'default' : 'pointer',
                  opacity: mode === 'edit' || effectivePending ? 0.65 : 1,
                  ...(guestButtonTypo || {
                    fontSize: 14,
                    fontWeight: 500,
                    color: theme.messageColor,
                  }),
                }}
              >
                <EditableText id={element.id} field="guestButtonText" text={element.guestButtonText||'Tiếp tục với tư cách khách mời'} formatting={element.textFormatting}/>
              </button>
            </form>
          ) : (
            <button
              type="button"
              data-gate-text-group="primaryButton"
              disabled={mode !== 'edit' && (seconds > 0 || !videoServerReady || effectivePending)}
              style={buttonStyle}
              onClick={() => void complete()}
            >
              <EditableText id={element.id} field="buttonText" text={resolvedPrimaryButtonText||''} formatting={element.textFormatting}/>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
