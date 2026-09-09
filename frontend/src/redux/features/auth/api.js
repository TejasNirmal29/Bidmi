import {
  buyerLogin,
  vendorLogin,
  platformLogin,
  forgotPassword,
  resetPassword,
  refreshToken,
  changePassword,
} from "./slice";

export {
  useGetMeQuery,
  useLazyGetMeQuery,
  useLogoutMutation,
  useLogoutAllDevicesMutation,
} from "./authApi";

const AuthAPI = {
  buyerLogin,
  vendorLogin,
  platformLogin,
  forgotPassword,
  resetPassword,
  refreshToken,
  changePassword,
};

export default AuthAPI;