
import Header from '../../components/customer/Header';
import { Logo } from '../../components/ui/Logo';
import CompanyAttribution from '../../components/ui/CompanyAttribution';
import SeoMetadata from '../../components/SeoMetadata';
import { Link } from 'react-router-dom';

export default function About() {
  return (
    <div className="min-h-screen bg-brand-light flex flex-col pb-24">
      <SeoMetadata
        title="About Tastifyy | Local Food. Real Flavours."
        description="Learn about Tastifyy, a local food discovery and ordering platform helping people explore restaurant menus and local food businesses in Sakoli."
        canonicalPath="/customer/about"
      />
      <Header />
      
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        <div className="bg-white rounded-3xl shadow-sm border border-gray-100 p-8 md:p-12 text-center">
          <div className="flex justify-center mb-8">
            <Logo size="xl" />
          </div>
          
          <h1 className="text-4xl font-black text-gray-900 mb-4 tracking-tight">About Tastifyy</h1>
          <p className="text-xl text-brand-primary font-bold mb-8">Local Food. Real Flavours.</p>
          
          <div className="space-y-6 text-gray-600 font-medium text-lg leading-relaxed text-left">
            <p>
              Tastifyy is a food discovery, ordering, and delivery platform that connects customers with local restaurants.
            </p>
            <CompanyAttribution className="text-sm font-semibold text-gray-600" />
            <p className="text-center flex flex-wrap justify-center gap-4">
              <Link to="/contact" className="font-bold text-brand-primary hover:underline">
                Contact Tastifyy customer care
              </Link>
              <Link to="/privacy-policy" className="font-bold text-brand-primary hover:underline">
                Privacy Policy
              </Link>
              <Link to="/terms" className="font-bold text-brand-primary hover:underline">
                Terms of Service
              </Link>
              <Link to="/delete-account" className="font-bold text-brand-primary hover:underline">
                Delete Account
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
