import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";

function Welcome() {
  const navigate = useNavigate();

  const { accessToken, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (!accessToken) {
      navigate("/auth/buyer-login", { replace: true });
      return;
    }

    const role = user?.role?.toUpperCase();

    if (role === "BUYER") {
      navigate("/buyer/home", { replace: true });
      return;
    }

    if (role === "VENDOR") {
      navigate("/vendor/home", { replace: true });
      return;
    }

    navigate("/auth/buyer-login", { replace: true });
  }, [accessToken, user, navigate]);

  return null;
}

export default Welcome;