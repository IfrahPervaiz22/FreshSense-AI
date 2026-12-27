import { useState, type FormEvent } from 'react';
import { Mail, MapPin, MessageSquareText } from 'lucide-react';
import { PublicLayout } from '../components/PublicLayout';

export function ContactPage() {
  const [validated, setValidated] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidated(true);
  };

  return (
    <PublicLayout>
      <section className="bg-gradient-to-b from-[#EEF5EF] to-[#F8FAF8]">
        <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-16">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#4A7658]">
            Contact us
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-[#18241D] sm:text-5xl">
            We’d love to hear from you.
          </h1>
          <p className="mt-4 max-w-2xl leading-7 text-[#596D60]">
            Have feedback or a question about FreshSense AI? Use the form below to try the
            validated contact experience.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-8 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <div className="rounded-3xl bg-[#234031] p-6 text-white sm:p-8">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/10 text-[#D5E8D8]">
              <MessageSquareText className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2 className="mt-5 font-display text-2xl font-bold">Get in touch</h2>
            <p className="mt-3 text-sm leading-6 text-[#D6E2D8]">
              This university project is still being developed. Contact delivery is not set up yet.
            </p>
            <div className="mt-7 space-y-4 border-t border-white/15 pt-5 text-sm text-[#E2EBE3]">
              <p className="flex items-center gap-3">
                <Mail className="h-4 w-4 text-[#BBD1BF]" aria-hidden="true" />
                Contact service not connected
              </p>
              <p className="flex items-center gap-3">
                <MapPin className="h-4 w-4 text-[#BBD1BF]" aria-hidden="true" />
                FreshSense AI project
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-[#E3EAE4] bg-white p-5 shadow-sm sm:p-8">
          <div
            role="status"
            className="mb-6 rounded-xl border border-[#E8E4CD] bg-[#FCFAF0] px-4 py-3 text-sm leading-6 text-[#6E6747]"
          >
            This form is not connected to a contact service. Submitting it will not send or store
            your message.
          </div>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="contact-name" className="mb-1.5 block text-sm font-semibold text-[#304638]">
                Name
              </label>
              <input
                id="contact-name"
                name="name"
                type="text"
                autoComplete="name"
                minLength={2}
                maxLength={100}
                required
                className="w-full rounded-xl border border-[#DCE5DD] bg-[#FCFDFC] px-4 py-3 text-sm text-[#18241D] outline-none transition focus:border-[#6D9A78] focus:ring-4 focus:ring-[#EAF2EC]"
                placeholder="Your name"
              />
            </div>
            <div>
              <label htmlFor="contact-email" className="mb-1.5 block text-sm font-semibold text-[#304638]">
                Email
              </label>
              <input
                id="contact-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                className="w-full rounded-xl border border-[#DCE5DD] bg-[#FCFDFC] px-4 py-3 text-sm text-[#18241D] outline-none transition focus:border-[#6D9A78] focus:ring-4 focus:ring-[#EAF2EC]"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label htmlFor="contact-message" className="mb-1.5 block text-sm font-semibold text-[#304638]">
                Message
              </label>
              <textarea
                id="contact-message"
                name="message"
                rows={5}
                minLength={10}
                maxLength={2000}
                required
                className="w-full resize-y rounded-xl border border-[#DCE5DD] bg-[#FCFDFC] px-4 py-3 text-sm leading-6 text-[#18241D] outline-none transition focus:border-[#6D9A78] focus:ring-4 focus:ring-[#EAF2EC]"
                placeholder="How can we help?"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#3D6B53] px-5 py-3.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-[#2F5642] sm:w-auto"
            >
              Submit message
            </button>
            {validated ? (
              <p role="status" className="rounded-xl bg-[#F1F5F1] px-4 py-3 text-sm leading-6 text-[#34543F]">
                Your details passed validation, but no message was sent because the contact form is
                not connected to a service.
              </p>
            ) : null}
          </form>
        </div>
      </section>
    </PublicLayout>
  );
}
