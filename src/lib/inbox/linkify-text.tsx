import Linkify from 'linkify-react';

interface LinkifyTextProps {
  text: string;
  isAgent: boolean;
  className?: string;
}

/** Render message text with safe, clickable HTTP(S) and www links. */
export function LinkifyText({ text, isAgent, className }: LinkifyTextProps) {
  return (
    <Linkify
      as="span"
      className={className}
      options={{
        defaultProtocol: 'https',
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
        className: isAgent
          ? 'text-primary-foreground underline underline-offset-2 hover:opacity-80'
          : 'text-link underline underline-offset-2 hover:text-link dark:text-link dark:hover:text-link',
        validate: {
          url: (url) => /^https?:\/\//i.test(url) || /^www\./i.test(url),
        },
      }}
    >
      {text}
    </Linkify>
  );
}
