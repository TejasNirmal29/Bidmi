const Appconfig = {
  NAME: "Bidmi Backend",
  PORT: process.env.PORT ?? 8000,
  PREFIX: {
    V1: "/api/v1",
    V2: "/api/v2",
  },
  HEALTH_CHECK: "/health",
  SALT: 10,
};

export default Appconfig;
