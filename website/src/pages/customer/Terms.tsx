import { Link } from 'react-router-dom';
import Header from '../../components/customer/Header';
import SeoMetadata from '../../components/SeoMetadata';
import CompanyAttribution from '../../components/ui/CompanyAttribution';

export default function Terms() {
  return (
    <div className="min-h-screen bg-brand-light flex flex-col pb-24">
      <SeoMetadata
        title="Terms of Service | Tastifyy"
        description="Terms and conditions governing use of the Tastifyy food ordering and delivery platform."
        canonicalPath="/terms"
      />
      <Header />

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        <article className="bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-12 space-y-6 text-gray-700 leading-relaxed">
          <div className="border-b border-gray-100 pb-6">
            <h1 className="text-3xl sm:text-4xl font-black text-gray-900 tracking-tight">Terms of Service</h1>
            <p className="text-sm text-gray-500 mt-2">Effective Date: January 2, 2027 • Operated by NKSKILLEDGE PRIVATE LIMITED</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">1. Platform Role</h2>
            <p>
              Tastifyy connects customers with independent local restaurants and delivery partners. Restaurants are responsible for food preparation, hygiene, pricing accuracy, and allergen disclosures.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">2. Orders, Pricing & Payments</h2>
            <p>
              Final bill totals—including item prices, taxes, delivery charges, platform fees, coupon discounts, and optional delivery partner tips—are displayed prior to checkout. Online payments are processed via Razorpay; Cash on Delivery orders require payment upon receipt.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">3. Cancellations & Refunds</h2>
            <p>
              Orders cancelled prior to restaurant preparation or due to unfulfilled delivery are eligible for a full refund to the original payment method according to Razorpay settlement timelines.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-bold text-gray-900">4. Account Use</h2>
            <p>
              You agree to provide accurate delivery contact details and refrain from misuse of promotional codes or automated scraping. Accounts can be deleted anytime from the app or{' '}
              <Link to="/delete-account" className="font-bold text-brand-primary hover:underline">
                Account Deletion page
              </Link>
              .
            </p>
          </section>

          <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
            <CompanyAttribution className="text-xs font-semibold text-gray-500" />
            <div className="flex gap-4 text-sm font-semibold">
              <Link to="/privacy-policy" className="text-brand-primary hover:underline">Privacy Policy</Link>
              <Link to="/contact" className="text-brand-primary hover:underline">Contact</Link>
            </div>
          </div>
        </article>
      </main>
    </div>
  );
}
