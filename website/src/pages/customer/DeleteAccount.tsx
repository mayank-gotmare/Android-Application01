import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Header, { CUSTOMER_CARE_PHONE } from '../../components/customer/Header';
import SeoMetadata from '../../components/SeoMetadata';
import CompanyAttribution from '../../components/ui/CompanyAttribution';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';

export default function DeleteAccount() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleWebDelete = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await api.delete('/auth/account');
      await logout();
      setSuccessMsg('Your Tastifyy account, saved addresses, favorites, and profile photo have been permanently deleted.');
      setConfirming(false);
      setTimeout(() => navigate('/customer/home'), 2500);
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { error?: { message?: string } } } };
      setErrorMsg(
        apiErr?.response?.data?.error?.message ||
          'Unable to delete account right now. Please ensure no orders are currently active.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-light flex flex-col pb-24">
      <SeoMetadata
        title="Delete Account | Tastifyy"
        description="Request deletion of your Tastifyy account and associated personal data."
        canonicalPath="/delete-account"
      />
      <Header />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-12 space-y-6 text-gray-700 leading-relaxed">
          <div className="border-b border-gray-100 pb-6">
            <h1 className="text-3xl sm:text-4xl font-black text-gray-900 tracking-tight">Delete Your Tastifyy Account</h1>
            <p className="text-sm text-gray-500 mt-2">Self-service & support data deletion instructions</p>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-bold text-gray-900">What is deleted immediately</h2>
            <ul className="list-disc pl-6 space-y-1">
              <li>Your profile name, email address, phone number, date of birth, and profile photo.</li>
              <li>All saved delivery addresses, favorite restaurants, and push notification tokens.</li>
              <li>Active login sessions and authentication credentials.</li>
            </ul>
            <p className="text-sm text-gray-500">
              Note: Historical completed order/payment records may be retained in anonymized form for statutory tax and accounting compliance. Active in-progress orders must be completed or cancelled first.
            </p>
          </div>

          <div className="rounded-2xl bg-brand-light p-5 border border-orange-100 space-y-2">
            <h2 className="text-base font-bold text-gray-900">Option 1: Delete inside the Android App</h2>
            <p className="text-sm">
              Open Tastifyy → tap <strong>Account</strong> (bottom navigation) → <strong>Account Settings</strong> → <strong>Delete Account</strong> → confirm deletion.
            </p>
          </div>

          <div className="rounded-2xl bg-gray-50 p-5 border border-gray-200 space-y-3">
            <h2 className="text-base font-bold text-gray-900">Option 2: Delete Directly on Web</h2>
            {successMsg ? (
              <p className="text-sm font-semibold text-green-700 bg-green-50 border border-green-200 rounded-xl p-3">
                {successMsg}
              </p>
            ) : user ? (
              <div className="space-y-3">
                <p className="text-sm">
                  Signed in as <strong>{user.name}</strong> ({user.email || user.phone}).
                </p>
                {errorMsg && (
                  <p className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                    {errorMsg}
                  </p>
                )}
                {!confirming ? (
                  <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 transition-colors"
                  >
                    Delete My Account
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleWebDelete}
                      className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {submitting ? 'Deleting...' : 'Confirm Permanent Deletion'}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setConfirming(false)}
                      className="rounded-xl bg-gray-200 px-4 py-2.5 text-sm font-bold text-gray-800 hover:bg-gray-300"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm">
                <Link to="/customer/login" className="font-bold text-brand-primary hover:underline">
                  Sign in to your account
                </Link>{' '}
                to delete immediately online, or contact Customer Care at{' '}
                <span className="font-semibold text-gray-900">{CUSTOMER_CARE_PHONE}</span> from your registered mobile number.
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
            <CompanyAttribution className="text-xs font-semibold text-gray-500" />
            <div className="flex gap-4 text-sm font-semibold">
              <Link to="/privacy-policy" className="text-brand-primary hover:underline">Privacy Policy</Link>
              <Link to="/contact" className="text-brand-primary hover:underline">Contact</Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
