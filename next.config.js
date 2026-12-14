/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: '/anmeld',
        destination: 'https://g.page/r/CbHZ1EYRhAzlEBM/review',
        permanent: false,
      },
      // Gamle adresser fra den tidligere hjemmeside (Search Console: 404)
      {
        source: '/index.html',
        destination: '/',
        permanent: true,
      },
      {
        source: '/foto',
        destination: '/om',
        permanent: true,
      },
      // Kort link til kørelærere
      {
        source: '/koreproveangst',
        destination: '/praestationsangst#koreprove',
        permanent: true,
      },
    ]
  },
};

module.exports = nextConfig;
