import { Link } from 'react-router-dom';
import Header, { CUSTOMER_CARE_PHONE } from '../../components/customer/Header';
import SeoMetadata from '../../components/SeoMetadata';
import CompanyAttribution from '../../components/ui/CompanyAttribution';

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-brand-light flex flex-col pb-24">
      <SeoMetadata
        title="Privacy Policy | Tastifyy"
        description="Read how Tastifyy collects, uses, and protects your personal information, location data, and payment details."
        canonicalPath="/privacy-policy"
      />
      <Header />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        <article className="bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-12 space-y-6 text-gray-700 leading-relaxed">
          <div className="border-b border-gray-100 pb-6">
            <h1 className="text-3xl sm:text-4xl font-black text-gray-900 tracking-tight">Privacy Policy</h1>
            <p className="text-sm text-gray-500 mt-2">Effective Date: January 2, 2027 • Operated by NKSKILLEDGE PRIVATE LIMITED</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">1. Information We Collect</h2>
            <p>
              To provide food discovery, ordering, and live delivery services on Tastifyy, we collect the following information when you use our mobile app or website:
            </p>
            <ul className="list-disc pl-6 space-y-1">
              <li><strong>Account & Profile Details:</strong> Name, phone number, email address, date of birth (optional), and optional profile photo.</li>
              <li><strong>Delivery Addresses & Location:</strong> Approximate and precise GPS coordinates, selected pincode/region, and Google Maps links to show nearby restaurants and navigate deliveries.</li>
              <li><strong>Orders & Payments:</strong> Cart items, order history, and payment status processed securely through Razorpay (we do not store raw card numbers or UPI PINs).</li>
              <li><strong>Device & Notification Identifiers:</strong> Push notification tokens (FCM) and device identifiers for real-time order updates and account security.</li>
              <li><strong>Partner Uploads:</strong> Restaurant menu photos, logos, covers, and KYC documents uploaded voluntarily by restaurant or delivery partners.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">2. How We Use Your Data</h2>
            <ul className="list-disc pl-6 space-y-1">
              <li>Authenticate your account via OTP, email/password, or Google Sign-In.</li>
              <li>Detect your service region, compute accurate delivery distances/charges, and fulfill orders.</li>
              <li>Send transactional notifications regarding order confirmation, preparation, and delivery.</li>
              <li>Prevent fraud, abuse, and duplicate coupon redemptions.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">3. Data Sharing</h2>
            <p>
              We do not sell your personal information. Relevant delivery details (name, delivery address, contact phone, and order items) are shared only with the fulfilling restaurant, assigned delivery partner, and essential infrastructure providers (authentication, cloud storage, push notifications, and Razorpay payment processing).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">4. Data Retention & Account Deletion</h2>
            <p>
              You can delete your Tastifyy account and erase personal profile details, saved addresses, and favorites directly inside the app (<strong>Account → Account Settings → Delete Account</strong>) or online via our{' '}
              <Link to="/delete-account" className="font-bold text-brand-primary hover:underline">
                Account Deletion page
              </Link>
              . Completed financial invoices may be retained as required for tax and legal compliance.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">5. Contact Us</h2>
            <p>
              For privacy questions or data requests, contact our support team at{' '}
              <span className="font-semibold text-gray-900">{CUSTOMER_CARE_PHONE}</span> or visit{' '}
              <Link to="/contact" className="font-bold text-brand-primary hover:underline">
                Contact Tastifyy
              </Link>
              .
            </p>
          </section>

          <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
            <CompanyAttribution className="text-xs font-semibold text-gray-500" />
            <div className="flex gap-4 text-sm font-semibold">
              <Link to="/terms" className="text-brand-primary hover:underline">Terms of Service</Link>
              <Link to="/delete-account" className="text-brand-primary hover:underline">Delete Account</Link>
            </div>
          </div>
        </article>
      </main>
    </div>
  );
}
