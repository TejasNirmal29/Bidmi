import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { useLogoutMutation } from "@redux/features/auth/authApi";
import authSlice from "@redux/features/auth/slice";
import Loading from "@components/Loading";
import { Flex } from "antd";
import Wrapper from "@components/Wrapper";
import { getLoginPathForRole } from "@utils/auth/roles";

function Logout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const [logoutApi] = useLogoutMutation();
  const loginPath = getLoginPathForRole(user?.role);

  useEffect(() => {
    let cancelled = false;

    const runLogout = async () => {
      try {
        await logoutApi().unwrap();
      } catch {
        if (!cancelled) dispatch(authSlice.actions.logout());
      } finally {
        if (!cancelled) navigate(loginPath, { replace: true });
      }
    };

    const timeout = setTimeout(runLogout, 800);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [dispatch, logoutApi, navigate, loginPath]);

  return (
    <Flex
      align="center"
      justify="center"
      style={{ height: "100dvh", width: "100vw" }}
    >
      <Wrapper style={{ width: "fit-content", textAlign: "center" }}>
        <Loading />
        <br />
        See you again, Bye!
      </Wrapper>
    </Flex>
  );
}

export default Logout;
