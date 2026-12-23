# Plain English

## What this is

A live world map of ships, and a count of how many ships pass each big strait (Hormuz, Suez, Malacca, Panama...).

It runs on your Mac. Two things come out of it: the map you can look at, and a data feed. The feed is the point:
your devs plug their own graphics and tools into *that one feed*, so ten people all get live ship data without
each of them hitting a paid website.

## Why it is free and why nobody can complain

Ship radios (AIS) are public broadcast, like a radio station. Some companies charge hundreds a month to look at
them. We use **Open Waters AIS** instead: an open network that publishes its licenses and lets anyone read it for
free, no account. Its terms allow personal and hobby use free, and say exactly how to credit it. The strait counts
come from the **IMF's PortWatch**, which is official open data.

So we are not scraping a paid product. We are reading a public feed the way it is meant to be read, with our name
in the header, caching instead of hammering, and credit shown on the page.

## How to use it

1. Double-click `START-HERE.command`
2. The map opens in your browser
3. Keep the black window open while you use it, close it to stop

Drag the globe to spin it. Hover a dot to see the ship.

## Always only one copy

One running copy. Every extra copy uses up the same free allowance and makes the whole thing slower.

I left a few test copies running earlier and they hit a rate limit. The company's server then blocked this
network address for a few hours. If the map looks empty, that is why, not a bug. Two ways to fix it:

- Open **Activity Monitor**, search `node`, select the rows, click the X to quit them, then start again with
  `START-HERE.command`
- Or restart the Mac

## When it is not free anymore

Only for a real product with paying users. Two cheap ways out, in order:

1. A small radio receiver (about 15 EUR, USB stick plus antenna). Feed it into the network and you get a
   commercial allowance for free.
2. Their paid plan, 14 USD a month.

Hobby, prototype, internal tools, demo: free is fine.

## What the devs get

- The map page as a starting point
- A documented data feed address, and a machine-readable spec file, so their AI tools can build against it
  without guessing
- A file of house rules (`AGENTS.md`) telling their AI agents how not to break the free allowance
- Hourly saved copies of everything, so history exists even if a source disappears

They should not open their own connections to the ship provider. They use ours.
