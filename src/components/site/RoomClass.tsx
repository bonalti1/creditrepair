"use client";

import LiveClass, { type LiveClassLinks } from "./LiveClass";
import RoomDoor from "./RoomDoor";

// The room page's client side: the door and waiting room, then the class.
// (A server page cannot hand a render function to a client component, so the
// two are joined here.)

export default function RoomClass(props: Omit<React.ComponentProps<typeof RoomDoor>, "renderClass"> & { classProps: { host: string; demo: boolean; links: LiveClassLinks } }) {
  const { classProps, ...door } = props;
  return <RoomDoor {...door} renderClass={(firstName) => <LiveClass slug={door.slug} locale={door.locale} host={classProps.host} firstName={firstName} demo={classProps.demo} links={classProps.links} />} />;
}
