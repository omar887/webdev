function publicu(user) {
    return {
        id: user.id,
        username: user.username,
        karma: user.karma,
        avatarUrl: user.avatar_url,
        bannerUrl: user.banner_url ,
        createdAt: user.created_at,
        email : user.email,
        isadmin:user.isadmin
    }
}

module.exports={publicu}