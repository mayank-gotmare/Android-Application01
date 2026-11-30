import { useEffect } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, Sparkles, X } from 'lucide-react';
import { usePopupStore, type PopupType } from '../../store/popupStore';

const getVariantStyle = (type: PopupType) => {
  switch (type) {
    case 'success':
      return {
        accent: 'text-emerald-600',
        bgLight: 'bg-emerald-50',
        border: 'border-emerald-200',
        btnBg: 'bg-emerald-600 hover:bg-emerald-700',
        Icon: CheckCircle2,
      };
    case 'danger':
      return {
        accent: 'text-red-600',
        bgLight: 'bg-red-50',
        border: 'border-red-200',
        btnBg: 'bg-red-600 hover:bg-red-700',
        Icon: AlertCircle,
      };
    case 'warning':
      return {
        accent: 'text-amber-600',
        bgLight: 'bg-amber-50',
        border: 'border-amber-200',
        btnBg: 'bg-amber-600 hover:bg-amber-700',
        Icon: AlertTriangle,
      };
    case 'info':
      return {
        accent: 'text-blue-600',
        bgLight: 'bg-blue-50',
        border: 'border-blue-200',
        btnBg: 'bg-blue-600 hover:bg-blue-700',
        Icon: Info,
      };
    case 'brand':
    default:
      return {
        accent: 'text-brand-primary',
        bgLight: 'bg-[#FFF5E8]',
        border: 'border-[#FED7AA]',
        btnBg: 'bg-brand-primary hover:bg-brand-secondary',
        Icon: Sparkles,
      };
  }
};

export function ToastBanner() {
  const { toast, hideToast } = usePopupStore();

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      hideToast();
    }, toast.duration || 3500);
    return () => clearTimeout(timer);
  }, [toast, hideToast]);

  if (!toast) return null;

  const style = getVariantStyle(toast.type);
  const IconComponent = style.Icon;

  return (
    <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[99999] w-full max-w-md px-4 pointer-events-auto transition-all duration-300 animate-in fade-in slide-in-from-top-6">
      <div className={`flex items-center gap-3 p-3.5 bg-white rounded-2xl shadow-xl border ${style.border}`}>
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${style.bgLight} ${style.accent}`}>
          <IconComponent className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900 truncate">{toast.message}</p>
          {toast.description && (
            <p className="text-xs text-gray-500 line-clamp-2 mt-0.5">{toast.description}</p>
          )}
        </div>
        <button
          onClick={hideToast}
          className="p-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function PopUpDialog() {
  const { popup, hidePopup } = usePopupStore();

  if (!popup) return null;

  const style = getVariantStyle(popup.type);
  const IconComponent = style.Icon;

  const handlePrimary = () => {
    if (popup.onPrimaryPress) popup.onPrimaryPress();
    hidePopup();
  };

  const handleSecondary = () => {
    if (popup.onSecondaryPress) popup.onSecondaryPress();
    hidePopup();
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="fixed inset-0"
        onClick={() => {
          if (popup.dismissable) hidePopup();
        }}
      />
      <div className="relative w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-gray-100 text-center animate-in zoom-in-95 duration-200 z-10">
        <div className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center mb-4 border-2 ${style.bgLight} ${style.border} ${style.accent}`}>
          <IconComponent className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-black text-gray-900 mb-2">{popup.title}</h3>
        <p className="text-sm text-gray-600 mb-6 leading-relaxed">{popup.message}</p>
        <div className="flex items-center gap-3">
          {popup.secondaryButtonText && (
            <button
              onClick={handleSecondary}
              className="flex-1 py-3 px-4 rounded-xl border border-gray-200 text-gray-700 font-bold hover:bg-gray-50 transition-colors"
            >
              {popup.secondaryButtonText}
            </button>
          )}
          <button
            onClick={handlePrimary}
            className={`flex-1 py-3 px-4 rounded-xl text-white font-bold shadow-md transition-all ${
              popup.destructive ? 'bg-red-600 hover:bg-red-700' : style.btnBg
            }`}
          >
            {popup.primaryButtonText || 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PopUpProvider() {
  return (
    <>
      <ToastBanner />
      <PopUpDialog />
    </>
  );
}
