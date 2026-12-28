import type { SignInProvider } from '@relaymail/platform';
import { Copy, ExternalLink } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useRuntime } from '../app/runtime-context';
import { Field } from '../components/field';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

function PageLink({ url, children }: { url: string; children: ReactNode }) {
  const { platform } = useRuntime();
  return (
    <Button
      variant="link"
      className="h-auto gap-1 p-0 whitespace-normal [&_svg:not([class*='size-'])]:size-3"
      onClick={() => void platform.openExternal(url)}
    >
      {children}
      <ExternalLink aria-hidden />
    </Button>
  );
}

function RedirectAddress({ address }: { address: string }) {
  const copy = () =>
    navigator.clipboard.writeText(address).then(
      () => toast.success('Copied'),
      () => toast.error('That could not be copied. Select the text and copy it yourself.'),
    );
  return (
    <span className="mt-1 flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 text-xs break-all select-text">
        {address}
      </code>
      <Button size="sm" variant="outline" aria-label="Copy the redirect address" onClick={() => void copy()}>
        <Copy aria-hidden /> Copy
      </Button>
    </span>
  );
}

function GoogleSteps({ address }: { address: string }) {
  return (
    <>
      <li>
        <PageLink url="https://console.cloud.google.com/projectcreate">Create a project</PageLink> at Google.
        Any name will do.
      </li>
      <li>
        <PageLink url="https://console.cloud.google.com/apis/library/gmail.googleapis.com">
          Turn on the Gmail API
        </PageLink>{' '}
        for that project.
      </li>
      <li>
        <PageLink url="https://console.cloud.google.com/auth/overview">Open the sign-in settings</PageLink>,
        click “Get started” and choose the audience “External”.
      </li>
      <li>
        Under “Audience”, click “Publish app”. Otherwise you have to list every Gmail address there as a test
        user, and Google signs you out after seven days.
      </li>
      <li>
        Under “Clients”, create a client of the type “Web application” with this address under “Authorized
        redirect URIs”:
        <RedirectAddress address={address} />
      </li>
      <li>Copy the client ID and the client secret into the fields below.</li>
    </>
  );
}

function MicrosoftSteps({ address, isLocal }: { address: string; isLocal: boolean }) {
  return (
    <>
      <li>
        <PageLink url="https://entra.microsoft.com">Open Microsoft Entra</PageLink>, go to Entra ID &gt; App
        registrations and select “New registration”. That takes an Azure account, which can be a free one.
      </li>
      <li>
        As supported account types, choose “Any Entra ID Tenant + Personal Microsoft accounts”, and register
        the app.
      </li>
      <li>
        Under “Authentication”, add the platform “{isLocal ? 'Mobile and desktop applications' : 'Web'}” with
        this redirect address:
        <RedirectAddress address={address} />
      </li>
      {!isLocal && <li>Under “Certificates &amp; secrets”, make a client secret and copy its “Value”.</li>}
      <li>Copy the “Application (client) ID” from the overview into the field below.</li>
    </>
  );
}

interface SignInSetupProps {
  provider: SignInProvider;
  company: string;
  /** Where the provider sends the browser back to, without the path. */
  callbackUrl: string;
  onClose: () => void;
}

/** Walks through registering RelayMail with a provider, which has to happen once before its sign-in page works. */
export function SignInSetup({ provider, company, callbackUrl, onClose }: SignInSetupProps) {
  const { actions } = useRuntime();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const address = `${callbackUrl}/api/oauth/${provider}/callback`;
  const isLocal = new URL(callbackUrl).hostname === 'localhost';
  const needsSecret = provider === 'gmail' || !isLocal;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await actions.setUpSignIn(provider, { clientId, clientSecret: clientSecret.trim() || null });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That did not work.');
      setIsBusy(false);
    }
  };

  return (
    <form
      aria-label={`Set up sign-in with ${company}`}
      className="my-3 space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(event) => void submit(event)}
    >
      <p className="text-pretty">
        {company} only lets apps read mail that somebody has registered. You do that once for your own copy of
        RelayMail. After that, you can sign in with as many accounts as you like.
      </p>
      <ol className="list-decimal space-y-2 pl-5 text-pretty">
        {provider === 'gmail' ? (
          <GoogleSteps address={address} />
        ) : (
          <MicrosoftSteps address={address} isLocal={isLocal} />
        )}
      </ol>
      <Field label={provider === 'gmail' ? 'Client ID' : 'Application (client) ID'}>
        <Input
          required
          autoComplete="off"
          spellCheck={false}
          value={clientId}
          onChange={({ target }) => setClientId(target.value)}
        />
      </Field>
      <Field label={needsSecret ? 'Client secret' : 'Client secret (only for the platform “Web”)'}>
        <Input
          required={needsSecret}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={clientSecret}
          onChange={({ target }) => setClientSecret(target.value)}
        />
      </Field>
      {error && (
        <p role="alert" className="text-pretty text-destructive">
          {error}
        </p>
      )}
      {provider === 'gmail' && (
        <p className="text-xs text-pretty text-muted-foreground">
          Google then warns that it hasn’t verified the app. The app is your own copy of RelayMail, so you can
          go on from there.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={isBusy}>
          {isBusy ? 'Checking…' : 'Save and sign in'}
        </Button>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
