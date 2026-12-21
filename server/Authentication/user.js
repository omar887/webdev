function publicu(user) {
    return {
        id: user.id,
        username: user.username,
        karma: user.karma,
        avatar_url: user.avatar_url,
        banner_url: user.banner_url ,
        createdAt: user.created_at,
        email : user.email,
        isadmin:user.isadmin
    }
}

module.exports={publicu}