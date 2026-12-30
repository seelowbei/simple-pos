import { Navigate, useOutletContext } from "react-router";
import { PersonLoading } from "../../components/layout/PersonLayout.tsx";
import { homePath, type Me } from "../../lib/shop.ts";

export default function HomePage() {
  const me = useOutletContext<Me>();
  return (
    <>
      <Navigate to={homePath(me)} replace />
      <PersonLoading />
    </>
  );
}
