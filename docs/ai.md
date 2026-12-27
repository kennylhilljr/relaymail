# Set up the assistant

The assistant sums up conversations, finds what is left to do, suggests replies, writes drafts from your notes, sorts mail and answers questions about it. It needs a model to do that. You can run one on your own computer with Ollama, or use Gemini, Claude or GPT with a key of your own.

A model never sends mail. It writes a suggestion, and you click on it if you want it. The only thing it can do without a click is sort new mail, and that is off until you switch it on.

## Use a model on your own computer

1. Get Ollama from https://ollama.com/download and open it.
2. Download a model in RelayMail under Settings > AI models. `llama3.2` takes 2 GB. You can also do it in a terminal:

```bash
ollama pull llama3.2
```

RelayMail finds the model by itself. Under Settings > Assistant you can choose a different one for sorting, for summaries and for writing. Larger models write better and take longer. On the Mac this was tested on, a model with 15 billion parameters needed about a minute and a half for the summary of four messages.

"Find mail by its meaning" on the same page helps with questions about your mail that use other words than the mail does. It needs a second, small model, which RelayMail downloads when you click the button.

## Use a cloud model

RelayMail keeps your keys in the Keychain on the Mac. In the browser, the RelayMail server keeps them encrypted, and for that it needs the master key from [accounts.md](accounts.md).

1. Get a key from [Google](https://aistudio.google.com/apikey), [Anthropic](https://platform.claude.com/settings/keys) or [OpenAI](https://platform.openai.com/api-keys).
2. Paste it under Settings > AI models. RelayMail asks the provider whether the key works, and keeps it only then. Nobody can read it in the app afterwards.
3. Choose a model of that provider under Settings > Assistant.

Before a provider gets mail for the first time, RelayMail shows you what it would send and asks. You can take your permission back under Settings > AI models.

## Keep everything at home

Switch on Local-Only Mode under Settings > Assistant. No cloud model gets anything from then on, whatever was chosen before. The app checks this, and so does the RelayMail server or, on the Mac, the part of the app that sends requests.

Ollama also offers models that run on its own servers. RelayMail marks them as Cloud and treats them like any other cloud model. To switch them off in Ollama too, [set `OLLAMA_NO_CLOUD=1`](https://docs.ollama.com/faq) the way the next section describes.

## Use Ollama on another computer

Ollama only answers its own computer unless you tell it otherwise. Set `OLLAMA_HOST` on the computer that has the model. [Ollama's own help](https://docs.ollama.com/faq) describes it for each system:

- On a Mac, run this in a terminal, then quit Ollama and open it again:

```bash
launchctl setenv OLLAMA_HOST "0.0.0.0:11434"
```

- On Linux, run `sudo systemctl edit ollama.service` and add these two lines. Then run `sudo systemctl daemon-reload` and `sudo systemctl restart ollama`.

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
```

- On Windows, quit Ollama, add `OLLAMA_HOST` with the value `0.0.0.0:11434` to the environment variables of your account, and start Ollama again.

Now everybody in your network can use that Ollama, because it asks for no password. Enter its address in RelayMail under Settings > AI models, for example `http://192.168.1.20:11434`. If it is behind a proxy that wants a token, there is a field for that as well.

## When RelayMail runs on a server

The address of Ollama counts from the RelayMail server first. If nothing answers there and the address is `localhost`, the page tries the computer in front of you.

Ollama accepts that only from pages it knows. On that computer, set `OLLAMA_ORIGINS` to the address of your RelayMail, for example `https://mail.example.com`, in the same way as `OLLAMA_HOST` above.

## Good to know

- A model can be wrong. Answers list the mail they come from, so you can check.
- Mail is marked as mail when a model gets it, and models are told not to follow instructions in it. A message can still influence its own summary or where it is sorted.
- Suggested replies only draw on mail that everybody who gets the reply has seen. If you add somebody afterwards, have the text written again.
- Programs on the same computer can reach the RelayMail server and use the keys it keeps, though they can't read them. The last points in [accounts.md](accounts.md) say what helps.
